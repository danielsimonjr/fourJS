import { Vector3, type Matrix4 } from "@fourjs/math";
import { readPackedDepth } from "./read-packed-depth.js";
import type { Renderer } from "./renderer.js";
import type { RenderTarget } from "./render-target.js";
import type { ShadowMapCapture } from "./shadow-map-viewer.js";

/** Frozen shadow depth lookup. Returns undefined for lights without a rendered map. */
export type VoxelShadowVisibility = (
  light: object,
  position: Vector3,
) => number | undefined;

/** Captures the native shadow atlas produced by the supplied synchronous draw.
 * The returned lookup owns its CPU copy and stays valid across subsequent frames.
 */
export async function captureVoxelShadowMaps(
  renderer: Pick<Renderer, "renderEffect" | "readPixels"> & {
    shadowMapCapture?: ShadowMapCapture;
  },
  draw: () => void,
): Promise<VoxelShadowVisibility> {
  const previous = renderer.shadowMapCapture;
  const owners =
    previous?.owners ?? new Map<object, readonly [number, number]>();
  const records = new Map<
    object,
    { first: number; projections: Matrix4[]; bias: number }
  >();
  let image:
    | {
        target: RenderTarget;
        size: number;
        columns: number;
        rows: number;
        topFirst: boolean;
      }
    | undefined;
  renderer.shadowMapCapture = {
    owners,
    publish(target, lights, topFirst) {
      previous?.publish(target, lights, topFirst);
      records.clear();
      image = target
        ? {
            target,
            size: lights.shadowMapSize,
            columns: lights.shadowAtlasColumns,
            rows: lights.shadowAtlasRows,
            topFirst,
          }
        : undefined;
      if (!image) return;
      for (const [owner, [first, count]] of owners) {
        if (first >= lights.shadowTileCount) continue;
        const projections = lights.shadowTileMatrices
          .slice(first, Math.min(first + count, lights.shadowTileCount))
          .map((m) => m.clone());
        records.set(owner, {
          first,
          projections,
          bias: (owner as { shadow?: { bias?: number } }).shadow?.bias ?? 0,
        });
      }
    },
  };
  try {
    draw();
  } finally {
    if (previous) renderer.shadowMapCapture = previous;
    else delete renderer.shadowMapCapture;
  }
  if (!image || !records.size) return () => undefined;
  const { target, size, columns, rows, topFirst } = image;
  const width = target.width;
  const bytes = await readPackedDepth(renderer, target);
  const clip = new Vector3();
  return (light, position) => {
    const record = records.get(light);
    if (!record) return undefined;
    for (let i = 0; i < record.projections.length; i++) {
      const projection = record.projections[i],
        e = projection.elements;
      if (
        e[3] * position.x + e[7] * position.y + e[11] * position.z + e[15] <=
        0
      )
        continue;
      clip.copy(position).applyProjection(projection);
      if (Math.abs(clip.x) > 1 || Math.abs(clip.y) > 1 || Math.abs(clip.z) > 1)
        continue;
      const tile = record.first + i,
        row = Math.floor(tile / columns);
      const x =
        (tile % columns) * size +
        Math.min(size - 1, Math.floor((0.5 * clip.x + 0.5) * size));
      const y =
        (topFirst ? rows - 1 - row : row) * size +
        Math.min(size - 1, Math.floor((0.5 * clip.y + 0.5) * size));
      const offset = 4 * (y * width + x);
      const depth =
        (bytes[offset] * 65536 + bytes[offset + 1] * 256 + bytes[offset + 2]) /
        16777215;
      return Number(clip.z * 0.5 + 0.5 - record.bias <= depth);
    }
    return 1;
  };
}
