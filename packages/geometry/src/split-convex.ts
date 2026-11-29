import type { ConvexHull, ConvexHullFace } from "./convex-hull.js";
import type { Point3D } from "./primitives-3d.js";

/** A closed, oriented convex surface with shared vertices and local-space containment. */
export type ConvexSolid = Pick<ConvexHull, "faces" | "containsPoint">;

class CutPiece implements ConvexSolid {
  constructor(readonly faces: readonly ConvexHullFace[]) {}
  /** Tests against every outward supporting plane with a scale-relative rounding allowance. */
  containsPoint(p: Point3D): boolean {
    return this.faces.every(({ a, normal: n }) => {
      const x = p.x - a.x,
        y = p.y - a.y,
        z = p.z - a.z;
      return (
        n.x * x + n.y * y + n.z * z <=
        64 * Number.EPSILON * (Math.abs(x) + Math.abs(y) + Math.abs(z))
      );
    });
  }
}
function triangle(
  a: Point3D,
  b: Point3D,
  c: Point3D,
  normal: Point3D,
): ConvexHullFace {
  return Object.freeze({ a, b, c, normal });
}

/** A plane cut has one piece when disjoint or tangent, and two closed pieces when it crosses the interior. */
export interface ConvexCut {
  readonly positive: ConvexSolid | null;
  readonly negative: ConvexSolid | null;
}

/** Clips an immutable local-space solid against both sides of normal·point + constant = 0.
 * A nonnegative tolerance in local distance units suppresses cuts thinner than that distance.
 * An uncut solid retains its original hull instance.
 */
export function splitConvexHull(
  hull: ConvexSolid,
  plane: { readonly normal: Point3D; readonly constant: number },
  tolerance = 0,
): ConvexCut {
  const { normal, constant } = plane;
  const scale = Math.max(
    Math.abs(normal.x),
    Math.abs(normal.y),
    Math.abs(normal.z),
  );
  if (!(
    scale > 0 &&
    Number.isFinite(scale) &&
    Number.isFinite(constant) &&
    Number.isFinite(tolerance) &&
    tolerance >= 0
  ))
    throw new RangeError(
      "Expected a finite plane, nonzero normal and nonnegative cut tolerance.",
    );
  const x = normal.x / scale,
    y = normal.y / scale,
    z = normal.z / scale;
  const length = Math.hypot(x, y, z);
  const nx = x / length,
    ny = y / length,
    nz = z / length,
    k = constant / length / scale;
  const indices = new Map<Point3D, number>(),
    distances: number[] = [];
  let low = Infinity,
    high = -Infinity;
  for (const face of hull.faces)
    for (const p of [face.a, face.b, face.c]) {
      if (indices.has(p)) continue;
      const d = nx * p.x + ny * p.y + nz * p.z + k;
      if (Number.isNaN(d))
        throw new RangeError("Unrepresentable plane distance.");
      indices.set(p, distances.length);
      distances.push(d);
      low = Math.min(low, d);
      high = Math.max(high, d);
    }
  if (low >= -tolerance || high <= tolerance) {
    const positive = high >= -low;
    return {
      positive: positive ? hull : null,
      negative: positive ? null : hull,
    };
  }
  const above: ConvexHullFace[] = [],
    below: ConvexHullFace[] = [];
  const border = new Set<Point3D>();
  const intersections = new Map<string, Point3D>();
  for (const face of hull.faces) {
    const vertices = [face.a, face.b, face.c];
    const positive: Point3D[] = [],
      negative: Point3D[] = [];
    for (let i = 0; i < 3; i++) {
      const a = vertices[i],
        b = vertices[(i + 1) % 3],
        ia = indices.get(a)!,
        ib = indices.get(b)!;
      const da = distances[ia],
        db = distances[ib];
      if (da >= 0) positive.push(a);
      if (da <= 0) negative.push(a);
      if (da === 0) border.add(a);
      if (!((da > 0 && db < 0) || (da < 0 && db > 0))) continue;
      const key = Math.min(ia, ib) + "," + Math.max(ia, ib);
      let cut = intersections.get(key);
      if (!cut) {
        const scale = Math.max(Math.abs(da), Math.abs(db));
        const t = da / scale / (da / scale - db / scale);
        cut = Object.freeze({
          x: (1 - t) * a.x + t * b.x,
          y: (1 - t) * a.y + t * b.y,
          z: (1 - t) * a.z + t * b.z,
        });
        intersections.set(key, cut);
        border.add(cut);
      }
      positive.push(cut);
      negative.push(cut);
    }
    for (let i = 2; i < positive.length; i++)
      above.push(
        triangle(positive[0], positive[i - 1], positive[i], face.normal),
      );
    for (let i = 2; i < negative.length; i++)
      below.push(
        triangle(negative[0], negative[i - 1], negative[i], face.normal),
      );
  }
  const ring = [...border],
    center = { x: 0, y: 0, z: 0 };
  for (const p of ring) {
    center.x += p.x / ring.length;
    center.y += p.y / ring.length;
    center.z += p.z / ring.length;
  }
  Object.freeze(center);
  const axes = ["x", "y", "z"] as const,
    magnitude = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
  const main = magnitude.indexOf(Math.max(...magnitude)),
    u = axes[(main + 1) % 3],
    v = axes[(main + 2) % 3];
  const angle = (p: Point3D) => Math.atan2(p[v] - center[v], p[u] - center[u]);
  ring.sort((a, b) => angle(a) - angle(b));
  const outward = Object.freeze({ x: nx, y: ny, z: nz }),
    inward = Object.freeze({ x: -nx, y: -ny, z: -nz });
  if (outward[axes[main]] < 0) ring.reverse();
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    below.push(triangle(center, a, b, outward));
    above.push(triangle(center, b, a, inward));
  }
  return {
    positive: new CutPiece(Object.freeze(above)),
    negative: new CutPiece(Object.freeze(below)),
  };
}

/** Returns the volume and centroid of a uniformly dense closed convex hull in local coordinates. */
export function measureConvexHull(hull: ConvexSolid): {
  volume: number;
  centroid: Point3D;
} {
  const anchor = hull.faces[0].a;
  let volume = 0,
    x = 0,
    y = 0,
    z = 0;
  // Tetrahedra sharing a boundary vertex partition the solid. Accumulate around that vertex to retain translation precision.
  for (const f of hull.faces) {
    const ax = f.a.x - anchor.x,
      ay = f.a.y - anchor.y,
      az = f.a.z - anchor.z;
    const bx = f.b.x - anchor.x,
      by = f.b.y - anchor.y,
      bz = f.b.z - anchor.z;
    const cx = f.c.x - anchor.x,
      cy = f.c.y - anchor.y,
      cz = f.c.z - anchor.z;
    const mass =
      Math.abs(
        ax * (by * cz - bz * cy) +
          ay * (bz * cx - bx * cz) +
          az * (bx * cy - by * cx),
      ) / 6;
    if (mass === 0) continue;
    volume += mass;
    const weight = mass / volume;
    x += ((ax + bx + cx) / 4 - x) * weight;
    y += ((ay + by + cy) / 4 - y) * weight;
    z += ((az + bz + cz) / 4 - z) * weight;
  }
  if (!(
    volume > 0 &&
    Number.isFinite(volume) &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(z)
  ))
    throw new RangeError("Unrepresentable convex volume or centroid.");
  return {
    volume,
    centroid: { x: anchor.x + x, y: anchor.y + y, z: anchor.z + z },
  };
}
