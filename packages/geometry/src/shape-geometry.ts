import { BufferGeometry } from "./buffer-geometry.js";
import { mergeGeometries } from "./merge-geometries.js";
import {
  polygonGeometry2D,
  type PolygonGeometry2DOptions,
} from "./primitives.js";

/** Builds a lit XY surface with planar texture coordinates. Each shape in an array gets its own material group. */
export function shapeGeometry(
  input: PolygonGeometry2DOptions | readonly PolygonGeometry2DOptions[],
): BufferGeometry {
  const grouped = Array.isArray(input);
  const shapes: readonly PolygonGeometry2DOptions[] = grouped
    ? input
    : [input as PolygonGeometry2DOptions];
  const parts: BufferGeometry[] = [];
  try {
    for (const shape of shapes) {
      parts.push(polygonGeometry2D({ ...shape, planarSurface: true }));
    }
    if (!grouped) return parts.pop()!;
    if (!parts.length)
      return new BufferGeometry({
        positions: new Float32Array(),
        normals: new Float32Array(),
        uvs: new Float32Array(),
        indices: new Uint16Array(),
      });
    const merged = mergeGeometries(parts);
    let offset = 0;
    for (const [materialIndex, part] of parts.entries()) {
      merged.addGroup(offset, part.drawCount, materialIndex);
      offset += part.drawCount;
    }
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}
