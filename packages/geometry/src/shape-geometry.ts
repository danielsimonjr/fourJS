import { doubleSignedArea } from "./contour-area.js";
import { BufferGeometry } from "./buffer-geometry.js";
import { openPolygonRing, type Point2D } from "./tessellation.js";
import { mergeGeometries } from "./merge-geometries.js";
import {
  polygonGeometry2D,
  type PolygonGeometry2DOptions,
} from "./primitives.js";

/** Recovers one explicitly retraced bridge connecting a boundary to a hole. */
function bridgedShape(
  outline: readonly Point2D[],
  holes: readonly (readonly Point2D[])[],
) {
  const edges = new Map<string, number>();
  const key = (p: Point2D) => p.x + "," + p.y;
  for (let i = 0; i < outline.length; i++) {
    const a = key(outline[i]),
      b = key(outline[(i + 1) % outline.length]);
    const j = edges.get(b + ":" + a);
    if (j !== undefined) {
      // Omit both bridge traversals, retaining one copy of each endpoint.
      const first = outline.slice(j + 1, i + 1);
      const second = [...outline.slice(i + 1), ...outline.slice(0, j + 1)];
      const area = doubleSignedArea(first),
        other = doubleSignedArea(second);
      if (area * other >= 0) return;
      const firstIsOuter = Math.abs(area) > Math.abs(other);
      return polygonGeometry2D({
        outline: firstIsOuter ? first : second,
        holes: [...holes, firstIsOuter ? second : first],
        planarSurface: true,
      });
    }
    edges.set(a + ":" + b, i);
  }
}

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
      const outline = openPolygonRing(shape.outline);
      const holes = shape.holes?.map(openPolygonRing) ?? [];
      try {
        parts.push(polygonGeometry2D({ outline, holes, planarSurface: true }));
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        const bridged = bridgedShape(outline, holes);
        if (!bridged) throw error;
        parts.push(bridged);
      }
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
