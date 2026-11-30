import { midpointGeometry } from "./midpoint-streams.js";
import { BufferGeometry } from "./buffer-geometry.js";

/** Bisects long triangle edges with interpolated vertex data. Each pass cuts the longest edge once per triangle. */
export function tessellateMesh(
  source: BufferGeometry,
  maxEdgeLength = 0.1,
  maxIterations = 6,
  maxTriangles = 1_000_000,
): BufferGeometry {
  if (source.disposed || source.mode !== "triangles")
    throw new RangeError("Tessellation requires live triangle geometry.");
  if (
    !Number.isFinite(maxEdgeLength) ||
    maxEdgeLength <= 0 ||
    !Number.isSafeInteger(maxIterations) ||
    maxIterations < 0 ||
    !Number.isSafeInteger(maxTriangles) ||
    maxTriangles < 1 ||
    source.drawCount / 3 > maxTriangles
  )
    throw new RangeError(
      "Invalid tessellation edge length, iteration count or triangle budget.",
    );
  const positions = Array.from(source.positions);
  const parents: number[] = [];
  let triangles = Array.from(
    { length: source.drawCount },
    (_, i) => source.indices?.[i] ?? i,
  );
  function distance(a: number, b: number): number {
    const dx = positions[a * 3] - positions[b * 3],
      dy = positions[a * 3 + 1] - positions[b * 3 + 1],
      dz = positions[a * 3 + 2] - positions[b * 3 + 2];
    return dx * dx + dy * dy + dz * dz;
  }
  function midpoint(a: number, b: number) {
    const i = positions.length / 3;
    parents.push(a, b);
    for (let j = 0; j < 3; j++)
      positions.push((positions[3 * a + j] + positions[3 * b + j]) * 0.5);
    return i;
  }
  const limit = maxEdgeLength * maxEdgeLength;
  for (let pass = 0; pass < maxIterations; pass++) {
    const next: number[] = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i],
        b = triangles[i + 1],
        c = triangles[i + 2];
      const ab = distance(a, b),
        bc = distance(b, c),
        ac = distance(a, c);
      if (Math.max(ab, bc, ac) <= limit) {
        next.push(a, b, c);
        continue;
      }
      if (next.length + triangles.length - i + 3 > maxTriangles * 3)
        throw new RangeError("Tessellation exceeds its triangle budget.");
      if (ab >= bc && ab >= ac) {
        const m = midpoint(a, b);
        next.push(a, m, c, m, b, c);
      } else if (bc >= ac) {
        const m = midpoint(b, c);
        next.push(a, b, m, m, c, a);
      } else {
        const m = midpoint(a, c);
        next.push(a, b, m, m, b, c);
      }
    }
    if (next.length === triangles.length) break;
    triangles = next;
  }
  return midpointGeometry(source, positions, parents, triangles);
}
