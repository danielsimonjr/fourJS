import type { Vector3 } from "./vector3.js";

/** Tests a forward ray against a triangle, returning its parameter or -1. Optional weights follow authored vertex order. */
export function rayTriangleParameter(
  origin: Vector3,
  direction: Vector3,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  side: "front" | "back" | "double" = "double",
  barycentric?: Vector3,
): number {
  // Project parallel to the dominant ray axis (Woop, Benthin & Wald, 2013).
  // Adjacent triangles evaluate their shared edge from the same two vertices.
  const dx = Math.abs(direction.x),
    dy = Math.abs(direction.y),
    dz = Math.abs(direction.z);
  const depth = dx >= dy && dx >= dz ? "x" : dy >= dz ? "y" : "z";
  const along = direction[depth];
  if (along === 0) return -1;
  const next = depth === "x" ? "y" : depth === "y" ? "z" : "x";
  const last = depth === "x" ? "z" : depth === "y" ? "x" : "y";
  const x = along > 0 ? next : last,
    y = along > 0 ? last : next;
  const sx = direction[x] / along,
    sy = direction[y] / along;
  const az = a[depth] - origin[depth],
    bz = b[depth] - origin[depth],
    cz = c[depth] - origin[depth];
  const ax = a[x] - origin[x] - sx * az,
    ay = a[y] - origin[y] - sy * az;
  const bx = b[x] - origin[x] - sx * bz,
    by = b[y] - origin[y] - sy * bz;
  const cx = c[x] - origin[x] - sx * cz,
    cy = c[y] - origin[y] - sy * cz;
  const u = cx * by - cy * bx,
    v = ax * cy - ay * cx,
    w = bx * ay - by * ax;
  if (
    (u < 0 || v < 0 || w < 0) &&
    (side === "front" || u > 0 || v > 0 || w > 0)
  )
    return -1;
  const det = u + v + w;
  if (!Number.isFinite(det) || det === 0 || (side === "back" && det > 0))
    return -1;
  const t =
    az === bz && bz === cz
      ? az / along
      : (u * az + v * bz + w * cz) / along / det;
  if (!(t >= 0)) return -1;
  barycentric?.set(u / det, v / det, w / det);
  return t;
}
