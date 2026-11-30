import { Vector4, type DepthRange, type Matrix4 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";

/** Clip-space convention and optional visible distance for the far end of the guide. */
export interface CameraFrustumGuideOptions {
  readonly depthRange?: DepthRange;
  /** Positive camera-local distance along -Z. Required for an infinite far plane. */
  readonly farDistance?: number;
}

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;
const up = [
  [-0.3, 1.1],
  [0, 1.4],
  [0.3, 1.1],
] as const;

function guideVertices(
  inverse: Matrix4,
  {
    depthRange = "negative-one-to-one",
    farDistance,
  }: CameraFrustumGuideOptions,
): Float32Array {
  if (
    farDistance !== undefined &&
    (!Number.isFinite(farDistance) || farDistance <= 0)
  )
    throw new RangeError(
      "Frustum guide far distance must be finite and positive.",
    );
  const data = new Float32Array(11 * 3),
    h = new Vector4();
  const near =
    depthRange === "reversed-zero-to-one"
      ? 1
      : depthRange === "zero-to-one"
        ? 0
        : -1;
  const far = depthRange === "reversed-zero-to-one" ? 0 : 1;
  function project(i: number, x: number, y: number, z: number): void {
    h.set(x, y, z, 1).applyMatrix4(inverse);
    if (!Number.isFinite(h.w) || h.w === 0)
      throw new RangeError(
        "Unbounded frustum corner; supply a finite farDistance for infinite projections.",
      );
    data[i * 3] = h.x / h.w;
    data[i * 3 + 1] = h.y / h.w;
    data[i * 3 + 2] = h.z / h.w;
  }
  for (const [i, [x, y]] of corners.entries()) {
    project(i, x, y, near);
    const j = i + 4;
    if (farDistance === undefined) project(j, x, y, far);
    else {
      project(j, x, y, (near + far) / 2);
      const start = i * 3,
        end = j * 3;
      const dz = data[end + 2] - data[start + 2];
      const t = (-farDistance - data[start + 2]) / dz;
      if (dz >= 0 || t <= 0)
        throw new RangeError(
          "Frustum guide far distance must lie beyond the near plane.",
        );
      for (let c = 0; c < 3; c++)
        data[end + c] = data[start + c] + t * (data[end + c] - data[start + c]);
    }
  }
  for (const [i, [x, y]] of up.entries()) project(8 + i, x, y, near);
  if (!data.every(Number.isFinite))
    throw new RangeError(
      "Frustum guide vertices must fit finite float32 coordinates.",
    );
  return data;
}

/** A native line mesh showing the two clip planes, their four connecting edges, and an up marker.
 * Its positions are camera-local. Parent a mesh using the guide to the camera to follow its pose.
 */
export class CameraFrustumGeometry extends BufferGeometry {
  constructor(
    inverseProjection: Matrix4,
    options: CameraFrustumGuideOptions = {},
  ) {
    super({
      mode: "lines",
      positions: guideVertices(inverseProjection, options),
      indices: new Uint16Array([
        0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7,
        8, 9, 9, 10, 10, 8,
      ]),
    });
  }
  /** Rebuilds the guide from a new lens, preserving geometry identity and its line topology. */
  updateProjection(
    inverseProjection: Matrix4,
    options: CameraFrustumGuideOptions = {},
  ): this {
    this.positions = guideVertices(inverseProjection, options);
    return this;
  }
}
