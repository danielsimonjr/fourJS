import { BufferGeometry } from "./buffer-geometry.js";
import { openPolygonRing } from "./tessellation.js";
import { mergeGeometries } from "./merge-geometries.js";
import {
  polygonGeometry2D,
  type PolygonGeometry2DOptions,
} from "./primitives.js";

/** Builds a lit XY surface with planar texture coordinates. Omitting the input creates a unit triangle. Each shape in an array gets its own material group. */
export function shapeGeometry(
  input: PolygonGeometry2DOptions | readonly PolygonGeometry2DOptions[] = {
    outline: [
      { x: 0.5, y: -0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0, y: 0.5 },
    ],
  },
): BufferGeometry {
  const grouped = Array.isArray(input);
  const shapes: readonly PolygonGeometry2DOptions[] = grouped
    ? input
    : [input as PolygonGeometry2DOptions];
  const parts: BufferGeometry[] = [];
  try {
    for (const shape of shapes) {
      parts.push(
        polygonGeometry2D({
          outline: openPolygonRing(shape.outline),
          holes: shape.holes?.map(openPolygonRing),
          planarSurface: true,
        }),
      );
    }
    if (!grouped) return parts.pop()!;
    if (!parts.length)
      return new BufferGeometry({
        positions: new Float32Array(),
        normals: new Float32Array(),
        uvs: new Float32Array(),
        indices: new Uint16Array(),
      });
    return mergeGeometries(parts, true);
  } finally {
    for (const part of parts) part.dispose();
  }
}
