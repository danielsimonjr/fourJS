import { doubleSignedArea } from "./contour-area.js";
import { BufferGeometry } from "./buffer-geometry.js";
import { openPolygonRing, type Point2D } from "./tessellation.js";
import { mergeGeometries } from "./merge-geometries.js";
import {
  polygonGeometry2D,
  type PolygonGeometry2DOptions,
} from "./primitives.js";

/** Recovers exact boundary contacts with an unambiguous interior. */
function touchingShape(
  outline: readonly Point2D[],
  holes: readonly (readonly Point2D[])[],
) {
  const edges = new Map<string, number>();
  const vertices = new Map<string, number>();
  let contact: [number, number] | undefined;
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
    const previous = vertices.get(a);
    if (previous !== undefined) contact = [previous, i];
    vertices.set(a, i);
  }
  if (!contact || holes.length) return;
  const [start, end] = contact;
  const lobes = [
    outline.slice(start, end),
    [...outline.slice(end), ...outline.slice(0, start)],
  ];
  if (doubleSignedArea(lobes[0]) * doubleSignedArea(lobes[1]) <= 0) return;
  // Bounding boxes meeting at a single point certify disjoint interiors.
  const bounds = lobes.map((ring) => {
    const box = {
      left: Infinity,
      right: -Infinity,
      bottom: Infinity,
      top: -Infinity,
    };
    for (const p of ring) {
      box.left = Math.min(box.left, p.x);
      box.right = Math.max(box.right, p.x);
      box.bottom = Math.min(box.bottom, p.y);
      box.top = Math.max(box.top, p.y);
    }
    return box;
  });
  const [a, b] = bounds;
  if (
    Math.min(a.right, b.right) !== Math.max(a.left, b.left) ||
    Math.min(a.top, b.top) !== Math.max(a.bottom, b.bottom)
  )
    return;
  const parts: BufferGeometry[] = [];
  try {
    for (const ring of lobes)
      parts.push(polygonGeometry2D({ outline: ring, planarSurface: true }));
    return mergeGeometries(parts);
  } finally {
    for (const part of parts) part.dispose();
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
        const touching = touchingShape(outline, holes);
        if (!touching) throw error;
        parts.push(touching);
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
