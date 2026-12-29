import type { BufferGeometry } from "./buffer-geometry.js";

const F64_SCRATCH = new Float64Array(1);
const U32_SCRATCH = new Uint32Array(F64_SCRATCH.buffer);
const INT32_SENTINEL = -2147483648;
const CELL_BIAS = 1 + 1e-10;

function hashDouble(h: number, value: number): number {
  if (value === 0) return Math.imul(h ^ 0x13579bdf, 0x9e3779b1);
  if (value !== value) return Math.imul(h ^ 0x7fc00000, 0x9e3779b1);
  F64_SCRATCH[0] = value;
  h = Math.imul(h ^ U32_SCRATCH[0], 0x9e3779b1);
  return Math.imul(h ^ U32_SCRATCH[1], 0x9e3779b1);
}

function hashSafeInt(h: number, cell: number): number {
  if (cell >= -2147483648 && cell <= 2147483647) {
    return Math.imul(h ^ (cell | 0), 0x9e3779b1);
  }
  const hi = Math.floor(cell / 4294967296) | 0;
  const lo = cell | 0;
  h = Math.imul(h ^ hi, 0x9e3779b1);
  return Math.imul(h ^ lo, 0x9e3779b1);
}

function cellEqual(a: number, b: number, cellSize: number): boolean {
  const ca = Math.trunc((a * CELL_BIAS) / cellSize);
  const cb = Math.trunc((b * CELL_BIAS) / cellSize);
  const safeA = Number.isSafeInteger(ca);
  const safeB = Number.isSafeInteger(cb);
  if (safeA !== safeB) return false;
  return safeA ? ca === cb : a === b || (a !== a && b !== b);
}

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
  const vertexCount = result.vertexCount;

  // Group corners by position into flat singly-linked lists preserving ascending order.
  let tableSize = 16;
  const target = vertexCount * 2;
  while (tableSize < target) tableSize <<= 1;
  const mask = tableSize - 1;
  const table = new Int32Array(tableSize).fill(-1);
  const groupVert = new Int32Array(vertexCount);
  const groupHash = new Int32Array(vertexCount);
  const groupHead = new Int32Array(vertexCount).fill(-1);
  const groupTail = new Int32Array(vertexCount);
  const nextCorner = new Int32Array(vertexCount).fill(-1);
  const cornerGroup = new Int32Array(vertexCount);
  let groupCount = 0;

  if (positionCellSize === 0) {
    const u32 = new Uint32Array(
      positions.buffer,
      positions.byteOffset,
      positions.length,
    );
    for (let v = 0, p = 0; v < vertexCount; v++, p += 3) {
      let bx = u32[p];
      let by = u32[p + 1];
      let bz = u32[p + 2];
      if (bx === 0x80000000) bx = 0;
      if (by === 0x80000000) by = 0;
      if (bz === 0x80000000) bz = 0;
      let h =
        Math.imul(bx, 73856093) ^
        Math.imul(by, 19349663) ^
        Math.imul(bz, 83492791);
      h ^= h >>> 16;
      const vx = positions[p];
      const vy = positions[p + 1];
      const vz = positions[p + 2];
      let slot = h & mask;
      let gid = -1;
      for (let probe = 1; ; probe++) {
        const g = table[slot];
        if (g < 0) {
          gid = groupCount++;
          groupVert[gid] = v;
          groupHash[gid] = h;
          groupHead[gid] = v;
          groupTail[gid] = v;
          table[slot] = gid;
          break;
        }
        if (groupHash[g] === h) {
          const op = groupVert[g] * 3;
          if (
            positions[op] === vx &&
            positions[op + 1] === vy &&
            positions[op + 2] === vz
          ) {
            gid = g;
            nextCorner[groupTail[gid]] = v;
            groupTail[gid] = v;
            break;
          }
        }
        slot = (slot + probe) & mask;
      }
      cornerGroup[v] = gid;
    }
  } else {
    const qxArr = new Int32Array(vertexCount);
    const qyArr = new Int32Array(vertexCount);
    const qzArr = new Int32Array(vertexCount);
    for (let v = 0, p = 0; v < vertexCount; v++, p += 3) {
      const vx = positions[p];
      const vy = positions[p + 1];
      const vz = positions[p + 2];
      // The small bias preserves nominal decimal cell edges as in r187.
      const cx = Math.trunc((vx * CELL_BIAS) / positionCellSize);
      const cy = Math.trunc((vy * CELL_BIAS) / positionCellSize);
      const cz = Math.trunc((vz * CELL_BIAS) / positionCellSize);
      const xOk = cx > INT32_SENTINEL && cx <= 2147483647;
      const yOk = cy > INT32_SENTINEL && cy <= 2147483647;
      const zOk = cz > INT32_SENTINEL && cz <= 2147483647;
      const qx = xOk ? cx | 0 : INT32_SENTINEL;
      const qy = yOk ? cy | 0 : INT32_SENTINEL;
      const qz = zOk ? cz | 0 : INT32_SENTINEL;
      let h = 2166136261 | 0;
      h = xOk
        ? Math.imul(h ^ qx, 73856093)
        : Number.isSafeInteger(cx)
          ? hashSafeInt(h, cx)
          : hashDouble(h ^ 0x5a5a5a5a, vx);
      h = yOk
        ? Math.imul(h ^ qy, 19349663)
        : Number.isSafeInteger(cy)
          ? hashSafeInt(h, cy)
          : hashDouble(h ^ 0x5a5a5a5a, vy);
      h = zOk
        ? Math.imul(h ^ qz, 83492791)
        : Number.isSafeInteger(cz)
          ? hashSafeInt(h, cz)
          : hashDouble(h ^ 0x5a5a5a5a, vz);
      h ^= h >>> 16;
      const hasSentinel = !(xOk && yOk && zOk);

      let slot = h & mask;
      let gid = -1;
      for (let probe = 1; ; probe++) {
        const g = table[slot];
        if (g < 0) {
          gid = groupCount++;
          groupVert[gid] = v;
          groupHash[gid] = h;
          qxArr[gid] = qx;
          qyArr[gid] = qy;
          qzArr[gid] = qz;
          groupHead[gid] = v;
          groupTail[gid] = v;
          table[slot] = gid;
          break;
        }
        if (
          groupHash[g] === h &&
          qxArr[g] === qx &&
          qyArr[g] === qy &&
          qzArr[g] === qz
        ) {
          if (!hasSentinel) {
            gid = g;
            nextCorner[groupTail[gid]] = v;
            groupTail[gid] = v;
            break;
          }
          const op = groupVert[g] * 3;
          if (
            (xOk || cellEqual(vx, positions[op], positionCellSize)) &&
            (yOk || cellEqual(vy, positions[op + 1], positionCellSize)) &&
            (zOk || cellEqual(vz, positions[op + 2], positionCellSize))
          ) {
            gid = g;
            nextCorner[groupTail[gid]] = v;
            groupTail[gid] = v;
            break;
          }
        }
        slot = (slot + probe) & mask;
      }
      cornerGroup[v] = gid;
    }
  }

  // Precompute corner face-normal lengths once (avoids redundant Math.hypot inside O(degree^2)).
  const lengths = new Float64Array(vertexCount);
  for (let v = 0, i = 0; v < vertexCount; v++, i += 3) {
    const nx = faces[i];
    const ny = faces[i + 1];
    const nz = faces[i + 2];
    const lenSq = nx * nx + ny * ny + nz * nz;
    lengths[v] =
      lenSq > 1e-300 && lenSq < 1e300
        ? Math.sqrt(lenSq)
        : Math.hypot(nx, ny, nz);
  }

  const output = new Float32Array(faces.length);
  const limit = Math.cos(creaseAngle);
  for (let corner = 0, i = 0; corner < vertexCount; corner++, i += 3) {
    const length = lengths[corner];
    if (length === 0) continue;
    const nx = faces[i];
    const ny = faces[i + 1];
    const nz = faces[i + 2];
    const scaledLimit = limit * length;
    let x = 0;
    let y = 0;
    let z = 0;
    for (
      let other = groupHead[cornerGroup[corner]];
      other >= 0;
      other = nextCorner[other]
    ) {
      const j = other * 3;
      const a = faces[j];
      const b = faces[j + 1];
      const c = faces[j + 2];
      if (
        corner === other ||
        nx * a + ny * b + nz * c >= scaledLimit * lengths[other]
      ) {
        x += a;
        y += b;
        z += c;
      }
    }
    const sumSq = x * x + y * y + z * z;
    const sumLength =
      sumSq > 1e-300 && sumSq < 1e300
        ? Math.sqrt(sumSq)
        : Math.hypot(x, y, z) || 1;
    output[i] = x / sumLength;
    output[i + 1] = y / sumLength;
    output[i + 2] = z / sumLength;
  }
  result.normals = output;
  return result;
}
