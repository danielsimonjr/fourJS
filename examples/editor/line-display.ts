import { dashedLineGeometry, type BufferGeometry } from "fourJS/geometry";
import { materialNumbers, type SurfaceOptions } from "./material-options.js";

interface Segments {
  positions: ArrayLike<number>;
  indices?: ArrayLike<number>;
  skin?: unknown;
  joints?: unknown;
}

/** Use the same defaults for the form, native preview and Three JSON. */
export function dashPattern(surface: SurfaceOptions) {
  return {
    dashSize: surface.dashSize ?? materialNumbers.dashSize[1],
    gapSize: surface.gapSize ?? materialNumbers.gapSize[1],
    scale: surface.dashScale ?? materialNumbers.dashScale[1],
  };
}

function length(data: Segments, edge: number) {
  const { positions: p, indices } = data;
  const a = (indices?.[edge] ?? edge) * 3;
  const b = (indices?.[edge + 1] ?? edge + 1) * 3;
  return Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
}

/** Reject expensive subdivisions before allocating point pairs. Keep the
 * authored geometry visible and editable even if the requested preview is too dense. */
export function lineWarning(data: Segments, surface: SurfaceOptions) {
  const { dashSize, gapSize, scale } = dashPattern(surface);
  if (surface.lineStyle !== "dashed" || gapSize === 0) return;
  if (data.skin || data.joints) return "Skinned lines use the basic preview.";
  const count = data.indices?.length ?? data.positions.length / 3;
  if (count > 65_536) return "More than 32,768 segments use the basic preview.";
  // A partial period carried over from the preceding segment can add one dash.
  let remaining = Math.min(65_536, 4096 + count);
  for (let edge = 0; edge < count; edge += 2) {
    remaining -=
      1 + Math.ceil((length(data, edge) * scale) / (dashSize + gapSize));
    if (!(remaining >= 0))
      return "Too many dashes. Increase the dash or gap size, or reduce the scale.";
  }
}

/** Cache a preview until a pattern changes. Never subdivide the authored mesh. */
export function lineDisplay(source: BufferGeometry) {
  let preview: BufferGeometry | undefined;
  let previous = "";
  function update(surface: SurfaceOptions) {
    const pattern = dashPattern(surface);
    const key =
      surface.lineStyle === "dashed" && pattern.gapSize > 0
        ? [pattern.dashSize, pattern.gapSize, pattern.scale].join("/")
        : "";
    if (key === previous) return;
    previous = key;
    preview?.dispose();
    preview = undefined;
    if (!key || lineWarning(source, surface)) return;

    const { positions: p, colors, indices } = source;
    const count = indices?.length ?? source.vertexCount;
    const points = [];
    for (let i = 0; i < count; i++) {
      const j = (indices?.[i] ?? i) * 3;
      // For gradients, split each pair in distance space. Y identifies the
      // original pair, even where disconnected or overlapping lines coincide.
      if (colors) {
        const edge = i - (i % 2);
        points.push({
          x: i === edge ? 0 : length(source, edge),
          y: edge,
          z: 0,
        });
      } else points.push({ x: p[j], y: p[j + 1], z: p[j + 2] });
    }
    preview = dashedLineGeometry(points, {
      ...pattern,
      segments: true,
      continuousSegments: true,
    });
    if (!colors) return;
    const q = preview.positions;
    const rgba = new Float32Array(preview.vertexCount * 4);
    for (let i = 0; i < preview.vertexCount; i++) {
      const edge = q[3 * i + 1];
      const a = indices?.[edge] ?? edge;
      const b = indices?.[edge + 1] ?? edge + 1;
      const t = Math.min(1, q[3 * i] / points[edge + 1].x);
      for (let j = 0; j < 3; j++)
        q[3 * i + j] = (1 - t) * p[3 * a + j] + t * p[3 * b + j];
      for (let j = 0; j < 4; j++)
        rgba[4 * i + j] = (1 - t) * colors[4 * a + j] + t * colors[4 * b + j];
    }
    preview.markDirty();
    preview.colors = rgba;
  }
  return {
    update,
    get geometry() {
      return preview ?? source;
    },
    dispose() {
      preview?.dispose();
    },
  };
}
