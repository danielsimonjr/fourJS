import type { Box3 } from "./box3.js";
import type { Triangle } from "./triangle.js";
import { Vector3 } from "./vector3.js";

const a = new Vector3(),
  b = new Vector3(),
  c = new Vector3(),
  ab = new Vector3(),
  bc = new Vector3(),
  ca = new Vector3(),
  normal = new Vector3(),
  half = new Vector3();

/** A separating axis exists when every projected vertex lies strictly beyond one box face. */
function separated(x: number, y: number, z: number): boolean {
  const bound =
    half.x * Math.abs(x) + half.y * Math.abs(y) + half.z * Math.abs(z);
  const p = a.x * x + a.y * y + a.z * z,
    q = b.x * x + b.y * y + b.z * z,
    r = c.x * x + c.y * y + c.z * z;
  return Math.min(p, q, r) > bound || Math.max(p, q, r) < -bound;
}

/** Three axes perpendicular to this triangle edge and to an AABB edge. */
function separatedAtEdge(edge: Vector3): boolean {
  return (
    separated(0, -edge.z, edge.y) ||
    separated(edge.z, 0, -edge.x) ||
    separated(-edge.y, edge.x, 0)
  );
}

/** Inclusive 3D overlap with a finite axis-aligned box. Degenerate triangles act as segments or points.
 * Uses the box face normals, triangle normal and nine edge cross-products as separating axes.
 */
export function boxIntersectsTriangle(box: Box3, triangle: Triangle): boolean {
  if (box.isEmpty()) return false;
  for (const key of ["x", "y", "z"] as const) {
    const lo = box.min[key],
      hi = box.max[key];
    const u = triangle.a[key],
      v = triangle.b[key],
      w = triangle.c[key];
    if (Math.max(u, v, w) < lo || Math.min(u, v, w) > hi) return false;
    // An exact power-of-two coordinate rescaling keeps cross products and projections
    // in range even for very small or large authored units.
    const largest = Math.max(
      Math.abs(lo),
      Math.abs(hi),
      Math.abs(u),
      Math.abs(v),
      Math.abs(w),
    );
    const scale =
      largest > 1e75 || (largest > 0 && largest < 1e-75)
        ? 2 ** Math.max(-1022, Math.min(1023, Math.floor(Math.log2(largest))))
        : 1;
    const low = lo / scale,
      high = hi / scale;
    const center = (low + high) * 0.5;
    half[key] = (high - low) * 0.5;
    a[key] = u / scale - center;
    b[key] = v / scale - center;
    c[key] = w / scale - center;
  }
  ab.subVectors(b, a);
  bc.subVectors(c, b);
  ca.subVectors(a, c);
  if (separatedAtEdge(ab) || separatedAtEdge(bc) || separatedAtEdge(ca))
    return false;
  normal.crossVectors(ab, bc);
  return !separated(normal.x, normal.y, normal.z);
}
