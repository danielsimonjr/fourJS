import type { BufferGeometry } from "./buffer-geometry.js";

/**
 * Returns an independent unindexed triangle mesh with angle-based smoothing boundaries.
 * At each corner, averages the unit normals of incident faces within the crease angle.
 * Coincident base positions can share shading across UV seams while retaining separate UVs.
 * A positive positionCellSize groups coordinates by truncation to grid cells before smoothing.
 */
export function creasedNormalsGeometry(
  source: BufferGeometry,
  creaseAngle = Math.PI / 3,
  positionCellSize = 0,
): BufferGeometry {
  if (
    source.mode !== "triangles" ||
    !Number.isFinite(creaseAngle) ||
    creaseAngle < 0 ||
    creaseAngle > Math.PI
  )
    throw new RangeError(
      "Creased normals require triangle geometry and an angle in [0, π].",
    );
  if (!Number.isFinite(positionCellSize) || positionCellSize < 0)
    throw new RangeError("Position cell size must be finite and nonnegative.");
  const result = source.indices ? source.toNonIndexed() : source.clone();
  result.computeVertexNormals();
  if (creaseAngle === 0) return result;
  const faces = result.normals!;
  const positions = result.positions;
  const atPosition = new Map<string, number[]>(),
    groups: number[][] = [];
  // The small bias preserves nominal decimal cell edges as in r187.
  const coordinateKey = (value: number): string => {
    if (positionCellSize === 0) return String(value);
    const cell = Math.trunc((value * (1 + 1e-10)) / positionCellSize);
    // Float32 positions this large relative to a cell already have unique coordinates.
    return Number.isSafeInteger(cell) ? String(cell) : "v" + String(value);
  };
  for (let offset = 0; offset < positions.length; offset += 3) {
    const key =
      coordinateKey(positions[offset]) +
      "," +
      coordinateKey(positions[offset + 1]) +
      "," +
      coordinateKey(positions[offset + 2]);
    let adjacent = atPosition.get(key);
    if (!adjacent) {
      adjacent = [];
      atPosition.set(key, adjacent);
    }
    adjacent.push(offset);
    groups.push(adjacent);
  }
  const output = new Float32Array(faces.length),
    limit = Math.cos(creaseAngle);
  for (let corner = 0; corner < groups.length; corner++) {
    const i = corner * 3;
    const nx = faces[i],
      ny = faces[i + 1],
      nz = faces[i + 2];
    const length = Math.hypot(nx, ny, nz);
    if (length === 0) continue;
    let x = 0,
      y = 0,
      z = 0;
    for (const j of groups[corner]) {
      const a = faces[j],
        b = faces[j + 1],
        c = faces[j + 2];
      if (
        i === j ||
        nx * a + ny * b + nz * c >= limit * length * Math.hypot(a, b, c)
      ) {
        x += a;
        y += b;
        z += c;
      }
    }
    const sumLength = Math.hypot(x, y, z) || 1;
    output[i] = x / sumLength;
    output[i + 1] = y / sumLength;
    output[i + 2] = z / sumLength;
  }
  result.normals = output;
  return result;
}
