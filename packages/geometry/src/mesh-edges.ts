import { BufferGeometry } from "./buffer-geometry.js";
import { requireGroupedIndexTotal } from "./work-limit.js";

const F64_SCRATCH = new Float64Array(1);
const U32_SCRATCH = new Uint32Array(F64_SCRATCH.buffer);
const INT32_SENTINEL = -2147483648;

/** Hashes only rounded values that could not fit the signed position cache. */
function hashQuantized(h: number, value: number): number {
  if (Number.isNaN(value)) return Math.imul(h ^ 0x7fc00000, 0x9e3779b1);
  F64_SCRATCH[0] = value;
  h = Math.imul(h ^ U32_SCRATCH[0], 0x9e3779b1);
  return Math.imul(h ^ U32_SCRATCH[1], 0x9e3779b1);
}

/** Leave half the slots empty and keep every slot addressable by a signed bit mask. */
function edgeTableSize(count: number): number {
  if (count > 2 ** 30)
    throw new RangeError("Edge table exceeds the signed slot range.");
  let size = 16;
  while (size < count * 2) size *= 2;
  return size;
}

function quantEqual(a: number, b: number): boolean {
  const qa = Math.round(a * 10000);
  const qb = Math.round(b * 10000);
  return qa === qb || (qa !== qa && qb !== qb);
}

/** Assigns each vertex a canonical position ID matching `${key(x)},${key(y)},${key(z)}`. */
function buildPositionIds(
  positions: Float32Array,
  vertexCount: number,
  quantize: boolean,
): Int32Array {
  const tableSize = edgeTableSize(vertexCount);
  const posIds = new Int32Array(vertexCount);
  const mask = tableSize - 1;
  const table = new Int32Array(tableSize).fill(-1);
  const uniqueVert = new Int32Array(vertexCount);
  const uniqueHash = new Int32Array(vertexCount);
  let uniqueCount = 0;

  if (!quantize) {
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
      for (let probe = 1; ; probe++) {
        const uid = table[slot];
        if (uid < 0) {
          const id = uniqueCount++;
          uniqueVert[id] = v;
          uniqueHash[id] = h;
          table[slot] = id;
          posIds[v] = id;
          break;
        }
        if (uniqueHash[uid] === h) {
          const op = uniqueVert[uid] * 3;
          if (
            positions[op] === vx &&
            positions[op + 1] === vy &&
            positions[op + 2] === vz
          ) {
            posIds[v] = uid;
            break;
          }
        }
        slot = (slot + probe) & mask;
      }
    }
  } else {
    const qxArr = new Int32Array(vertexCount);
    const qyArr = new Int32Array(vertexCount);
    const qzArr = new Int32Array(vertexCount);
    for (let v = 0, p = 0; v < vertexCount; v++, p += 3) {
      const rx = Math.round(positions[p] * 10000);
      const ry = Math.round(positions[p + 1] * 10000);
      const rz = Math.round(positions[p + 2] * 10000);
      const xOk = rx > INT32_SENTINEL && rx <= 2147483647;
      const yOk = ry > INT32_SENTINEL && ry <= 2147483647;
      const zOk = rz > INT32_SENTINEL && rz <= 2147483647;
      const qx = xOk ? rx | 0 : INT32_SENTINEL;
      const qy = yOk ? ry | 0 : INT32_SENTINEL;
      const qz = zOk ? rz | 0 : INT32_SENTINEL;
      let h = 2166136261 | 0;
      h = xOk ? Math.imul(h ^ qx, 73856093) : hashQuantized(h, rx);
      h = yOk ? Math.imul(h ^ qy, 19349663) : hashQuantized(h, ry);
      h = zOk ? Math.imul(h ^ qz, 83492791) : hashQuantized(h, rz);
      h ^= h >>> 16;
      const hasSentinel = !(xOk && yOk && zOk);

      let slot = h & mask;
      for (let probe = 1; ; probe++) {
        const uid = table[slot];
        if (uid < 0) {
          const id = uniqueCount++;
          uniqueVert[id] = v;
          uniqueHash[id] = h;
          qxArr[id] = qx;
          qyArr[id] = qy;
          qzArr[id] = qz;
          table[slot] = id;
          posIds[v] = id;
          break;
        }
        if (
          uniqueHash[uid] === h &&
          qxArr[uid] === qx &&
          qyArr[uid] === qy &&
          qzArr[uid] === qz
        ) {
          if (!hasSentinel) {
            posIds[v] = uid;
            break;
          }
          const op = uniqueVert[uid] * 3;
          if (
            (xOk || quantEqual(positions[p], positions[op])) &&
            (yOk || quantEqual(positions[p + 1], positions[op + 1])) &&
            (zOk || quantEqual(positions[p + 2], positions[op + 2]))
          ) {
            posIds[v] = uid;
            break;
          }
        }
        slot = (slot + probe) & mask;
      }
    }
  }
  return posIds;
}

/**
 * Extracts distinct triangle edges in first-encounter order, honoring authored material groups on indexed input.
 * @throws GeometryWorkLimitError when the groups draw more than 2^26 indices in all.
 */
export function wireframeGeometry(source: BufferGeometry): BufferGeometry {
  return extractEdges(source);
}

/** Extracts boundary and crease lines. The minimum angle between faces is in radians. */
export function edgesGeometry(
  source: BufferGeometry,
  thresholdAngle = Math.PI / 180,
): BufferGeometry {
  if (
    !Number.isFinite(thresholdAngle) ||
    thresholdAngle < 0 ||
    thresholdAngle > Math.PI
  ) {
    throw new RangeError("thresholdAngle must be between zero and π radians.");
  }
  return extractEdges(source, Math.cos(thresholdAngle));
}

/** Welds coincident positions across attribute seams when identifying shared edges. */
function extractEdges(
  source: BufferGeometry,
  threshold?: number,
): BufferGeometry {
  if (source.mode !== "triangles")
    throw new RangeError("Edge extraction requires triangle geometry.");
  const { positions, indices } = source;
  const vertexCount = source.vertexCount;
  const count = indices?.length ?? vertexCount;

  const groups =
    threshold === undefined && indices && source.groups.length
      ? source.groups
      : [{ start: 0, count }];

  let maxEdges = 0;
  for (let g = 0; g < groups.length; g++) {
    const start = Math.max(0, groups[g].start);
    const end = Math.min(count, groups[g].start + groups[g].count);
    if (end > start) maxEdges += end - start;
  }

  if (groups === source.groups) {
    requireGroupedIndexTotal(maxEdges);
    // Even overlapping, unaligned groups can only connect offsets one or two apart.
    maxEdges = Math.min(maxEdges, count * 2);
  }
  const tableSize = edgeTableSize(maxEdges);
  const mask = tableSize - 1;

  const posIds = buildPositionIds(
    positions,
    vertexCount,
    threshold !== undefined,
  );

  if (threshold === undefined) {
    // Wireframe: undirected unique edges, emitted directly in first-encounter order.
    const tableKeyA = new Int32Array(tableSize).fill(-1);
    const tableKeyB = new Int32Array(tableSize);
    let outBuf = new Float32Array(Math.min(Math.max(maxEdges, 16), 4096) * 6);
    let outLen = 0;

    function pushSegment(v1: number, v2: number): void {
      if (outLen + 6 > outBuf.length) {
        const next = new Float32Array(outBuf.length * 2);
        next.set(outBuf);
        outBuf = next;
      }
      const p1 = v1 * 3;
      const p2 = v2 * 3;
      outBuf[outLen] = positions[p1];
      outBuf[outLen + 1] = positions[p1 + 1];
      outBuf[outLen + 2] = positions[p1 + 2];
      outBuf[outLen + 3] = positions[p2];
      outBuf[outLen + 4] = positions[p2 + 1];
      outBuf[outLen + 5] = positions[p2 + 2];
      outLen += 6;
    }

    for (let g = 0; g < groups.length; g++) {
      const start = Math.max(0, groups[g].start);
      const end = Math.min(count, groups[g].start + groups[g].count);
      for (let index = start; index + 2 < end; index += 3) {
        const a = indices !== undefined ? indices[index] : index;
        const b = indices !== undefined ? indices[index + 1] : index + 1;
        const c = indices !== undefined ? indices[index + 2] : index + 2;
        const ka = posIds[a];
        const kb = posIds[b];
        const kc = posIds[c];
        if (ka === kb || kb === kc || kc === ka) continue;

        // Side 0: (a, b)
        {
          const lo = ka < kb ? ka : kb;
          const hi = ka < kb ? kb : ka;
          let slot =
            ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) & mask;
          for (let probe = 1; ; probe++) {
            const ta = tableKeyA[slot];
            if (ta < 0) {
              tableKeyA[slot] = lo;
              tableKeyB[slot] = hi;
              pushSegment(a, b);
              break;
            }
            if (ta === lo && tableKeyB[slot] === hi) break;
            slot = (slot + probe) & mask;
          }
        }
        // Side 1: (b, c)
        {
          const lo = kb < kc ? kb : kc;
          const hi = kb < kc ? kc : kb;
          let slot =
            ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) & mask;
          for (let probe = 1; ; probe++) {
            const ta = tableKeyA[slot];
            if (ta < 0) {
              tableKeyA[slot] = lo;
              tableKeyB[slot] = hi;
              pushSegment(b, c);
              break;
            }
            if (ta === lo && tableKeyB[slot] === hi) break;
            slot = (slot + probe) & mask;
          }
        }
        // Side 2: (c, a)
        {
          const lo = kc < ka ? kc : ka;
          const hi = kc < ka ? ka : kc;
          let slot =
            ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) & mask;
          for (let probe = 1; ; probe++) {
            const ta = tableKeyA[slot];
            if (ta < 0) {
              tableKeyA[slot] = lo;
              tableKeyB[slot] = hi;
              pushSegment(c, a);
              break;
            }
            if (ta === lo && tableKeyB[slot] === hi) break;
            slot = (slot + probe) & mask;
          }
        }
      }
    }

    return new BufferGeometry({
      positions: outBuf.slice(0, outLen),
      mode: "lines",
    });
  }

  // Crease + boundary edges: directed half-edge table with insertion-order preservation.
  const tableKeyA = new Int32Array(tableSize).fill(-1);
  const tableKeyB = new Int32Array(tableSize);
  const tableVal = new Int32Array(tableSize); // >= 0: active edge index; -2: paired (null)

  const edgeA = new Int32Array(maxEdges);
  const edgeB = new Int32Array(maxEdges);
  const edgeNx = new Float64Array(maxEdges);
  const edgeNy = new Float64Array(maxEdges);
  const edgeNz = new Float64Array(maxEdges);
  const edgeAlive = new Uint8Array(maxEdges);
  let edgeCount = 0;

  let outBuf = new Float32Array(Math.min(Math.max(maxEdges, 16), 4096) * 6);
  let outLen = 0;

  function appendSegment(v1: number, v2: number): void {
    if (outLen + 6 > outBuf.length) {
      const next = new Float32Array(outBuf.length * 2);
      next.set(outBuf);
      outBuf = next;
    }
    const p1 = v1 * 3;
    const p2 = v2 * 3;
    outBuf[outLen] = positions[p1];
    outBuf[outLen + 1] = positions[p1 + 1];
    outBuf[outLen + 2] = positions[p1 + 2];
    outBuf[outLen + 3] = positions[p2];
    outBuf[outLen + 4] = positions[p2 + 1];
    outBuf[outLen + 5] = positions[p2 + 2];
    outLen += 6;
  }

  function processHalfEdge(
    first: number,
    second: number,
    ka: number,
    kb: number,
    nx: number,
    ny: number,
    nz: number,
    limit: number,
  ): void {
    // Look up reverse directed edge (kb, ka).
    let rSlot =
      ((Math.imul(kb, 73856093) ^ Math.imul(ka, 19349663)) >>> 0) & mask;
    for (let probe = 1; ; probe++) {
      const ta = tableKeyA[rSlot];
      if (ta < 0) break;
      if (ta === kb && tableKeyB[rSlot] === ka) {
        const siblingIdx = tableVal[rSlot];
        if (siblingIdx >= 0) {
          if (
            edgeNx[siblingIdx] * nx +
              edgeNy[siblingIdx] * ny +
              edgeNz[siblingIdx] * nz <=
            limit
          ) {
            appendSegment(first, second);
          }
          edgeAlive[siblingIdx] = 0;
          tableVal[rSlot] = -2;
          return;
        }
        break;
      }
      rSlot = (rSlot + probe) & mask;
    }
    // Insert forward directed edge (ka, kb) if not present.
    let fSlot =
      ((Math.imul(ka, 73856093) ^ Math.imul(kb, 19349663)) >>> 0) & mask;
    for (let probe = 1; ; probe++) {
      const ta = tableKeyA[fSlot];
      if (ta < 0) {
        const idx = edgeCount++;
        tableKeyA[fSlot] = ka;
        tableKeyB[fSlot] = kb;
        tableVal[fSlot] = idx;
        edgeA[idx] = first;
        edgeB[idx] = second;
        edgeNx[idx] = nx;
        edgeNy[idx] = ny;
        edgeNz[idx] = nz;
        edgeAlive[idx] = 1;
        return;
      }
      if (ta === ka && tableKeyB[fSlot] === kb) return;
      fSlot = (fSlot + probe) & mask;
    }
  }

  for (let g = 0; g < groups.length; g++) {
    const start = Math.max(0, groups[g].start);
    const end = Math.min(count, groups[g].start + groups[g].count);
    for (let index = start; index + 2 < end; index += 3) {
      const a = indices !== undefined ? indices[index] : index;
      const b = indices !== undefined ? indices[index + 1] : index + 1;
      const c = indices !== undefined ? indices[index + 2] : index + 2;
      const ka = posIds[a];
      const kb = posIds[b];
      const kc = posIds[c];
      if (ka === kb || kb === kc || kc === ka) continue;
      const pa = a * 3;
      const pb = b * 3;
      const pc = c * 3;
      const ax = positions[pa];
      const ay = positions[pa + 1];
      const az = positions[pa + 2];
      const ux = positions[pb] - ax;
      const uy = positions[pb + 1] - ay;
      const uz = positions[pb + 2] - az;
      const vx = positions[pc] - ax;
      const vy = positions[pc + 1] - ay;
      const vz = positions[pc + 2] - az;
      const rnx = uy * vz - uz * vy;
      const rny = uz * vx - ux * vz;
      const rnz = ux * vy - uy * vx;
      // Distinct collinear vertices still define boundary segments. Their triangle
      // normal is zero and participates in crease pairing as in r187.
      const lenSq = rnx * rnx + rny * rny + rnz * rnz;
      const length =
        lenSq > 1e-300 && lenSq < 1e300
          ? Math.sqrt(lenSq)
          : Math.hypot(rnx, rny, rnz) || 1;
      const invLen = 1 / length;
      const nx = rnx * invLen;
      const ny = rny * invLen;
      const nz = rnz * invLen;

      processHalfEdge(a, b, ka, kb, nx, ny, nz, threshold);
      processHalfEdge(b, c, kb, kc, nx, ny, nz, threshold);
      processHalfEdge(c, a, kc, ka, nx, ny, nz, threshold);
    }
  }

  for (let e = 0; e < edgeCount; e++) {
    if (edgeAlive[e]) appendSegment(edgeA[e], edgeB[e]);
  }
  return new BufferGeometry({
    positions: outBuf.slice(0, outLen),
    mode: "lines",
  });
}
