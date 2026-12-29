import { Vector3 } from "@fourjs/math";
import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { mergeVertices } from "./merge-vertices.js";
import { createIndices } from "./primitive-support.js";

/** Adds the symmetric outer product of a unit face plane to a vertex quadric at offset `qOff`. */
function addPlane(
  quadrics: Float64Array,
  qOff: number,
  x: number,
  y: number,
  z: number,
  d: number,
): void {
  quadrics[qOff] += x * x;
  quadrics[qOff + 1] += x * y;
  quadrics[qOff + 2] += x * z;
  quadrics[qOff + 3] += x * d;
  quadrics[qOff + 4] += y * y;
  quadrics[qOff + 5] += y * z;
  quadrics[qOff + 6] += y * d;
  quadrics[qOff + 7] += z * z;
  quadrics[qOff + 8] += z * d;
  quadrics[qOff + 9] += d * d;
}

function quadricError(
  quadrics: Float64Array,
  qOff: number,
  x: number,
  y: number,
  z: number,
): number {
  const v =
    x *
      (quadrics[qOff] * x +
        2 * quadrics[qOff + 1] * y +
        2 * quadrics[qOff + 2] * z +
        2 * quadrics[qOff + 3]) +
    y *
      (quadrics[qOff + 4] * y +
        2 * quadrics[qOff + 5] * z +
        2 * quadrics[qOff + 6]) +
    z * (quadrics[qOff + 7] * z + 2 * quadrics[qOff + 8]) +
    quadrics[qOff + 9];
  return v > 0 ? v : 0;
}

/** Reduces an indexed draw while retaining source vertex IDs. Optional radii accumulate the maximum displacement of collapsed vertices. */
export function reduceMeshIndices(
  source: BufferGeometry,
  indices: Uint16Array | Uint32Array,
  target: number,
  radii?: Float64Array,
  surviving?: number[],
  local?: {
    accepts(a: number, b: number, face: readonly number[]): boolean;
    relocate(
      keep: number,
      drop: number,
      neighbors: ReadonlySet<number>,
    ): Vector3;
    commit(keep: number, drop: number, position: Vector3): void;
  },
): number[] {
  const pos = source.positions;
  const count = source.vertexCount;
  const center = source.computeBounds().min;
  const cx = center.x;
  const cy = center.y;
  const cz = center.z;

  const px = new Float64Array(count);
  const py = new Float64Array(count);
  const pz = new Float64Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 3) {
    px[i] = pos[p] - cx;
    py[i] = pos[p + 1] - cy;
    pz[i] = pos[p + 2] - cz;
  }

  const quadrics = new Float64Array(count * 10);
  const pinned = new Uint8Array(count);

  // Matching positions with different vertex indices form chart boundaries or
  // disconnected sheets. Keep their coincident coordinates paired.
  {
    let tableSize = 16;
    const desired = count * 2;
    while (tableSize < desired) tableSize <<= 1;
    const mask = tableSize - 1;
    const table = new Int32Array(tableSize).fill(-1);
    const u32 = new Uint32Array(pos.buffer, pos.byteOffset, pos.length);
    for (let i = 0, p = 0; i < count; i++, p += 3) {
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
      const vx = pos[p];
      const vy = pos[p + 1];
      const vz = pos[p + 2];
      let slot = h & mask;
      for (let probe = 1; ; probe++) {
        const dup = table[slot];
        if (dup < 0) {
          table[slot] = i;
          break;
        }
        const dp = dup * 3;
        if (pos[dp] === vx && pos[dp + 1] === vy && pos[dp + 2] === vz) {
          pinned[i] = 1;
          pinned[dup] = 1;
          break;
        }
        slot = (slot + probe) & mask;
      }
    }
  }

  const maxFaces = Math.floor(indices.length / 3);
  const fSource = new Int32Array(maxFaces);
  const fA = new Int32Array(maxFaces);
  const fB = new Int32Array(maxFaces);
  const fC = new Int32Array(maxFaces);
  const fNx = new Float64Array(maxFaces);
  const fNy = new Float64Array(maxFaces);
  const fNz = new Float64Array(maxFaces);
  const fONx = new Float64Array(maxFaces);
  const fONy = new Float64Array(maxFaces);
  const fONz = new Float64Array(maxFaces);
  let faceCount = 0;

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const abx = px[b] - px[a];
    const aby = py[b] - py[a];
    const abz = pz[b] - pz[a];
    const acx = px[c] - px[a];
    const acy = py[c] - py[a];
    const acz = pz[c] - pz[a];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (lenSq === 0) continue;
    const invLen = 1 / Math.sqrt(lenSq);
    const unx = nx * invLen;
    const uny = ny * invLen;
    const unz = nz * invLen;
    const d = -(unx * px[a] + uny * py[a] + unz * pz[a]);
    addPlane(quadrics, a * 10, unx, uny, unz, d);
    addPlane(quadrics, b * 10, unx, uny, unz, d);
    addPlane(quadrics, c * 10, unx, uny, unz, d);
    fSource[faceCount] = i / 3;
    fA[faceCount] = a;
    fB[faceCount] = b;
    fC[faceCount] = c;
    fNx[faceCount] = unx;
    fNy[faceCount] = uny;
    fNz[faceCount] = unz;
    fONx[faceCount] = unx;
    fONy[faceCount] = uny;
    fONz[faceCount] = unz;
    faceCount++;
  }

  const featureStreams: Float32Array[] = [];
  const featureWidths: number[] = [];
  if (source.normals) {
    featureStreams.push(source.normals);
    featureWidths.push(3);
  }
  if (source.tangents) {
    featureStreams.push(source.tangents);
    featureWidths.push(4);
  }
  if (source.uvs) {
    featureStreams.push(source.uvs);
    featureWidths.push(2);
  }
  if (source.uvs1) {
    featureStreams.push(source.uvs1);
    featureWidths.push(2);
  }
  if (source.colors) {
    featureStreams.push(source.colors);
    featureWidths.push(4);
  }
  if (source.weights) {
    featureStreams.push(source.weights);
    featureWidths.push(4);
  }
  const numFeatures = featureStreams.length;
  const joints = source.joints;

  function attributeDifference(a: number, b: number): number {
    let sum = 0;
    for (let f = 0; f < numFeatures; f++) {
      const s = featureStreams[f];
      const w = featureWidths[f];
      const oa = a * w;
      const ob = b * w;
      for (let c = 0; c < w; c++) {
        const diff = s[oa + c] - s[ob + c];
        sum += diff * diff;
      }
    }
    if (joints) {
      const ja = a * 4;
      const jb = b * 4;
      if (joints[ja] !== joints[jb]) sum += 1;
      if (joints[ja + 1] !== joints[jb + 1]) sum += 1;
      if (joints[ja + 2] !== joints[jb + 2]) sum += 1;
      if (joints[ja + 3] !== joints[jb + 3]) sum += 1;
    }
    return sum;
  }

  // Reusable per-pass flat buffers (zero allocations per collapse round).
  const incOffsets = new Int32Array(count + 1);
  const incCursor = new Int32Array(count);
  const incFaces = new Int32Array(maxFaces * 3);

  let edgeTableSize = 16;
  const desiredEdges = Math.max(16, maxFaces * 4);
  while (edgeTableSize < desiredEdges) edgeTableSize <<= 1;
  const edgeMask = edgeTableSize - 1;
  const edgeSlotIdx = new Int32Array(edgeTableSize);
  const maxEdgeCount = maxFaces * 3;
  const eA = new Int32Array(maxEdgeCount);
  const eB = new Int32Array(maxEdgeCount);
  const eF0 = new Int32Array(maxEdgeCount);
  const eF1 = new Int32Array(maxEdgeCount);
  const eCount = new Int32Array(maxEdgeCount);
  const eBalance = new Int32Array(maxEdgeCount);

  const seenFace = new Int32Array(maxFaces);
  let seenStamp = 0;
  const bfsQueue = new Int32Array(maxFaces);

  const neighborStamp = new Int32Array(count);
  let nStamp = 0;

  const edited = new Uint8Array(count);
  const removed = new Uint8Array(maxFaces);
  const replacements = new Int32Array(maxFaces);
  const discard = new Int32Array(maxFaces);

  const candCost = new Float64Array(maxEdgeCount * 2);
  const candKeep = new Int32Array(maxEdgeCount * 2);
  const candDrop = new Int32Array(maxEdgeCount * 2);
  const activeOrder = new Array<number>(maxEdgeCount * 2);
  const compareCandidates = (i: number, j: number): number =>
    candCost[i] - candCost[j] ||
    candKeep[i] - candKeep[j] ||
    candDrop[i] - candDrop[j];

  while (faceCount > target) {
    // 1. Build CSR incident faces per vertex and flat open-addressing edge table.
    incOffsets.fill(0);
    for (let i = 0; i < faceCount; i++) {
      incOffsets[fA[i] + 1]++;
      incOffsets[fB[i] + 1]++;
      incOffsets[fC[i] + 1]++;
    }
    for (let v = 0; v < count; v++) {
      incOffsets[v + 1] += incOffsets[v];
      incCursor[v] = incOffsets[v];
    }

    edgeSlotIdx.fill(-1);
    let edgeCount = 0;

    for (let i = 0; i < faceCount; i++) {
      const va = fA[i];
      const vb = fB[i];
      const vc = fC[i];
      incFaces[incCursor[va]++] = i;
      incFaces[incCursor[vb]++] = i;
      incFaces[incCursor[vc]++] = i;

      // 3 directed edges: (va, vb), (vb, vc), (vc, va)
      for (let side = 0; side < 3; side++) {
        const a = side === 0 ? va : side === 1 ? vb : vc;
        const b = side === 0 ? vb : side === 1 ? vc : va;
        const lo = a < b ? a : b;
        const hi = a < b ? b : a;
        let slot =
          ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) &
          edgeMask;
        for (let probe = 1; ; probe++) {
          const ei = edgeSlotIdx[slot];
          if (ei < 0) {
            const idx = edgeCount++;
            edgeSlotIdx[slot] = idx;
            eA[idx] = lo;
            eB[idx] = hi;
            eF0[idx] = i;
            eF1[idx] = -1;
            eCount[idx] = 1;
            eBalance[idx] = a === lo ? 1 : -1;
            break;
          }
          if (eA[ei] === lo && eB[ei] === hi) {
            if (eCount[ei] === 1) eF1[ei] = i;
            eCount[ei]++;
            eBalance[ei] += a === lo ? 1 : -1;
            break;
          }
          slot = (slot + probe) & edgeMask;
        }
      }
    }

    // 2. Preserve boundaries, inconsistent/nonmanifold edges, and sharp creases.
    for (let ei = 0; ei < edgeCount; ei++) {
      if (
        eCount[ei] !== 2 ||
        eBalance[ei] !== 0 ||
        fNx[eF0[ei]] * fNx[eF1[ei]] +
          fNy[eF0[ei]] * fNy[eF1[ei]] +
          fNz[eF0[ei]] * fNz[eF1[ei]] <
          0.5
      ) {
        pinned[eA[ei]] = 1;
        pinned[eB[ei]] = 1;
      }
    }

    // 3. An edge-manifold bow-tie still has disconnected incident face fans.
    for (let v = 0; v < count; v++) {
      const start = incOffsets[v];
      const end = incOffsets[v + 1];
      const deg = end - start;
      if (pinned[v] || deg === 0) continue;
      seenStamp++;
      let qHead = 0;
      let qTail = 0;
      const firstFace = incFaces[start];
      seenFace[firstFace] = seenStamp;
      bfsQueue[qTail++] = firstFace;
      while (qHead < qTail) {
        const fi = bfsQueue[qHead++];
        const va = fA[fi];
        const vb = fB[fi];
        const vc = fC[fi];
        for (let side = 0; side < 3; side++) {
          const n = side === 0 ? va : side === 1 ? vb : vc;
          if (n === v) continue;
          const lo = n < v ? n : v;
          const hi = n < v ? v : n;
          let slot =
            ((Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0) &
            edgeMask;
          for (let probe = 1; ; probe++) {
            const ei = edgeSlotIdx[slot];
            if (eA[ei] === lo && eB[ei] === hi) {
              const f0 = eF0[ei];
              if (seenFace[f0] !== seenStamp) {
                seenFace[f0] = seenStamp;
                bfsQueue[qTail++] = f0;
              }
              const f1 = eF1[ei];
              if (f1 >= 0 && seenFace[f1] !== seenStamp) {
                seenFace[f1] = seenStamp;
                bfsQueue[qTail++] = f1;
              }
              break;
            }
            slot = (slot + probe) & edgeMask;
          }
        }
      }
      if (qTail !== deg) pinned[v] = 1;
    }

    // 4. Score collapse candidates.
    let candCount = 0;
    for (let ei = 0; ei < edgeCount; ei++) {
      const a = eA[ei];
      const b = eB[ei];
      if (eCount[ei] !== 2 || (pinned[a] && pinned[b])) continue;
      if (local) {
        if (pinned[a] || pinned[b]) continue;
        const f0 = eF0[ei];
        const f1 = eF1[ei];
        if (
          !local.accepts(a, b, [fA[f0], fB[f0], fC[f0]]) &&
          !local.accepts(a, b, [fA[f1], fB[f1], fC[f1]])
        )
          continue;
      }
      const dx = px[a] - px[b];
      const dy = py[a] - py[b];
      const dz = pz[a] - pz[b];
      const distSq = dx * dx + dy * dy + dz * dz;
      const detail = distSq * (0.005 + attributeDifference(a, b));
      const qa = a * 10;
      const qb = b * 10;
      if (!pinned[b]) {
        const ax = px[a],
          ay = py[a],
          az = pz[a];
        candKeep[candCount] = a;
        candDrop[candCount] = b;
        candCost[candCount] =
          quadricError(quadrics, qb, ax, ay, az) +
          quadricError(quadrics, qa, ax, ay, az) +
          detail;
        activeOrder[candCount] = candCount;
        candCount++;
      }
      if (!pinned[a]) {
        const bx = px[b],
          by = py[b],
          bz = pz[b];
        candKeep[candCount] = b;
        candDrop[candCount] = a;
        candCost[candCount] =
          quadricError(quadrics, qa, bx, by, bz) +
          quadricError(quadrics, qb, bx, by, bz) +
          detail;
        activeOrder[candCount] = candCount;
        candCount++;
      }
    }

    activeOrder.length = candCount;
    activeOrder.sort(compareCandidates);

    edited.fill(0);
    removed.fill(0, 0, faceCount);
    let removedCount = 0;

    for (let ci = 0; ci < candCount; ci++) {
      if (faceCount - removedCount <= target) break;
      const idx = activeOrder[ci];
      const keep = candKeep[idx];
      const drop = candDrop[idx];
      if (edited[drop] || edited[keep]) continue;

      // Link condition: exactly 2 common neighbors between drop and keep.
      const dStart = incOffsets[drop];
      const dEnd = incOffsets[drop + 1];
      const kStart = incOffsets[keep];
      const kEnd = incOffsets[keep + 1];

      nStamp += 2;
      const markDrop = nStamp - 1;
      const markBoth = nStamp;
      for (let p = dStart; p < dEnd; p++) {
        const fi = incFaces[p];
        const va = fA[fi];
        const vb = fB[fi];
        const vc = fC[fi];
        if (va !== drop) neighborStamp[va] = markDrop;
        if (vb !== drop) neighborStamp[vb] = markDrop;
        if (vc !== drop) neighborStamp[vc] = markDrop;
      }
      let common = 0;
      for (let p = kStart; p < kEnd; p++) {
        const fi = incFaces[p];
        const va = fA[fi];
        const vb = fB[fi];
        const vc = fC[fi];
        if (va !== keep && neighborStamp[va] === markDrop) {
          neighborStamp[va] = markBoth;
          common++;
        }
        if (vb !== keep && neighborStamp[vb] === markDrop) {
          neighborStamp[vb] = markBoth;
          common++;
        }
        if (vc !== keep && neighborStamp[vc] === markDrop) {
          neighborStamp[vc] = markBoth;
          common++;
        }
      }
      if (common !== 2) continue;

      let repCount = 0;
      let disCount = 0;
      let valid = true;

      for (let p = dStart; p < dEnd; p++) {
        const fi = incFaces[p];
        const va = fA[fi];
        const vb = fB[fi];
        const vc = fC[fi];
        if (va === keep || vb === keep || vc === keep) {
          discard[disCount++] = fi;
          continue;
        }
        const na = va === drop ? keep : va;
        const nb = vb === drop ? keep : vb;
        const nc = vc === drop ? keep : vc;
        const abx = px[nb] - px[na];
        const aby = py[nb] - py[na];
        const abz = pz[nb] - pz[na];
        const acx = px[nc] - px[na];
        const acy = py[nc] - py[na];
        const acz = pz[nc] - pz[na];
        const nnx = aby * acz - abz * acy;
        const nny = abz * acx - abx * acz;
        const nnz = abx * acy - aby * acx;
        const dotCur = nnx * fNx[fi] + nny * fNy[fi] + nnz * fNz[fi];
        const dotOrig = nnx * fONx[fi] + nny * fONy[fi] + nnz * fONz[fi];
        const minDot = dotCur < dotOrig ? dotCur : dotOrig;
        const nLen = Math.sqrt(nnx * nnx + nny * nny + nnz * nnz);
        if (minDot <= 0.5 * nLen) {
          valid = false;
          break;
        }
        // The link test alone permits collapsing a tetrahedron into a pair of
        // identical opposite triangles. Refuse every duplicate face.
        const o1 = va === drop ? vb : va;
        const o2 = vc === drop ? vb : vc;
        let dupFound = false;
        for (let kp = kStart; kp < kEnd; kp++) {
          const j = incFaces[kp];
          const ja = fA[j];
          const jb = fB[j];
          const jc = fC[j];
          if (
            (ja === o1 || jb === o1 || jc === o1) &&
            (ja === o2 || jb === o2 || jc === o2)
          ) {
            dupFound = true;
            break;
          }
        }
        if (dupFound) {
          valid = false;
          break;
        }
        replacements[repCount++] = fi;
      }

      if (!valid || faceCount - removedCount - disCount < target) continue;

      if (radii) {
        const dx = px[drop] - px[keep];
        const dy = py[drop] - py[keep];
        const dz = pz[drop] - pz[keep];
        const cand = radii[drop] + Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (cand > radii[keep]) radii[keep] = cand;
      }

      if (local) {
        const ring = new Set<number>();
        for (let p = kStart; p < kEnd; p++) {
          const fi = incFaces[p];
          ring.add(fA[fi]);
          ring.add(fB[fi]);
          ring.add(fC[fi]);
        }
        for (let p = dStart; p < dEnd; p++) {
          const fi = incFaces[p];
          ring.add(fA[fi]);
          ring.add(fB[fi]);
          ring.add(fC[fi]);
        }
        ring.delete(keep);
        ring.delete(drop);
        const position = local.relocate(keep, drop, ring);
        const origX = px[keep],
          origY = py[keep],
          origZ = pz[keep];
        px[keep] = position.x - cx;
        py[keep] = position.y - cy;
        pz[keep] = position.z - cz;
        let safe = true;
        for (let p = kStart; p < kEnd && safe; p++) {
          const fi = incFaces[p];
          let isDis = false;
          for (let di = 0; di < disCount; di++) {
            if (discard[di] === fi) {
              isDis = true;
              break;
            }
          }
          if (isDis) continue;
          const na = fA[fi] === drop ? keep : fA[fi];
          const nb = fB[fi] === drop ? keep : fB[fi];
          const nc = fC[fi] === drop ? keep : fC[fi];
          const abx = px[nb] - px[na];
          const aby = py[nb] - py[na];
          const abz = pz[nb] - pz[na];
          const acx = px[nc] - px[na];
          const acy = py[nc] - py[na];
          const acz = pz[nc] - pz[na];
          const nnx = aby * acz - abz * acy;
          const nny = abz * acx - abx * acz;
          const nnz = abx * acy - aby * acx;
          const dotCur = nnx * fNx[fi] + nny * fNy[fi] + nnz * fNz[fi];
          const dotOrig = nnx * fONx[fi] + nny * fONy[fi] + nnz * fONz[fi];
          const minDot = dotCur < dotOrig ? dotCur : dotOrig;
          if (minDot <= 0.5 * Math.sqrt(nnx * nnx + nny * nny + nnz * nnz))
            safe = false;
        }
        for (let ri = 0; ri < repCount && safe; ri++) {
          const fi = replacements[ri];
          const na = fA[fi] === drop ? keep : fA[fi];
          const nb = fB[fi] === drop ? keep : fB[fi];
          const nc = fC[fi] === drop ? keep : fC[fi];
          const abx = px[nb] - px[na];
          const aby = py[nb] - py[na];
          const abz = pz[nb] - pz[na];
          const acx = px[nc] - px[na];
          const acy = py[nc] - py[na];
          const acz = pz[nc] - pz[na];
          const nnx = aby * acz - abz * acy;
          const nny = abz * acx - abx * acz;
          const nnz = abx * acy - aby * acx;
          const dotCur = nnx * fNx[fi] + nny * fNy[fi] + nnz * fNz[fi];
          const dotOrig = nnx * fONx[fi] + nny * fONy[fi] + nnz * fONz[fi];
          const minDot = dotCur < dotOrig ? dotCur : dotOrig;
          if (minDot <= 0.5 * Math.sqrt(nnx * nnx + nny * nny + nnz * nnz))
            safe = false;
        }
        if (!safe) {
          px[keep] = origX;
          py[keep] = origY;
          pz[keep] = origZ;
          continue;
        }
        local.commit(keep, drop, position);
      }

      for (let di = 0; di < disCount; di++) {
        const fi = discard[di];
        if (!removed[fi]) {
          removed[fi] = 1;
          removedCount++;
        }
      }
      for (let ri = 0; ri < repCount; ri++) {
        const fi = replacements[ri];
        if (fA[fi] === drop) fA[fi] = keep;
        else if (fB[fi] === drop) fB[fi] = keep;
        else fC[fi] = keep;
        const na = fA[fi],
          nb = fB[fi],
          nc = fC[fi];
        const abx = px[nb] - px[na],
          aby = py[nb] - py[na],
          abz = pz[nb] - pz[na];
        const acx = px[nc] - px[na],
          acy = py[nc] - py[na],
          acz = pz[nc] - pz[na];
        const nnx = aby * acz - abz * acy;
        const nny = abz * acx - abx * acz;
        const nnz = abx * acy - aby * acx;
        const len = Math.sqrt(nnx * nnx + nny * nny + nnz * nnz);
        if (len > 0) {
          const inv = 1 / len;
          fNx[fi] = nnx * inv;
          fNy[fi] = nny * inv;
          fNz[fi] = nnz * inv;
        } else {
          fNx[fi] = 0;
          fNy[fi] = 0;
          fNz[fi] = 0;
        }
      }
      if (local) {
        for (let p = kStart; p < kEnd; p++) {
          const fi = incFaces[p];
          const na = fA[fi],
            nb = fB[fi],
            nc = fC[fi];
          const abx = px[nb] - px[na],
            aby = py[nb] - py[na],
            abz = pz[nb] - pz[na];
          const acx = px[nc] - px[na],
            acy = py[nc] - py[na],
            acz = pz[nc] - pz[na];
          const nnx = aby * acz - abz * acy;
          const nny = abz * acx - abx * acz;
          const nnz = abx * acy - aby * acx;
          const len = Math.sqrt(nnx * nnx + nny * nny + nnz * nnz);
          if (len > 0) {
            const inv = 1 / len;
            fNx[fi] = nnx * inv;
            fNy[fi] = nny * inv;
            fNz[fi] = nnz * inv;
          } else {
            fNx[fi] = 0;
            fNy[fi] = 0;
            fNz[fi] = 0;
          }
        }
      }

      const qk = keep * 10;
      const qd = drop * 10;
      for (let j = 0; j < 10; j++) quadrics[qk + j] += quadrics[qd + j];

      // Disjoint one-rings may be edited in this pass using the same adjacency.
      edited[keep] = 1;
      edited[drop] = 1;
      for (let p = dStart; p < dEnd; p++) {
        const fi = incFaces[p];
        edited[fA[fi]] = 1;
        edited[fB[fi]] = 1;
        edited[fC[fi]] = 1;
      }
      for (let p = kStart; p < kEnd; p++) {
        const fi = incFaces[p];
        edited[fA[fi]] = 1;
        edited[fB[fi]] = 1;
        edited[fC[fi]] = 1;
      }
    }

    if (removedCount === 0) break;
    let write = 0;
    for (let i = 0; i < faceCount; i++) {
      if (removed[i]) continue;
      if (write !== i) {
        fSource[write] = fSource[i];
        fA[write] = fA[i];
        fB[write] = fB[i];
        fC[write] = fC[i];
        fNx[write] = fNx[i];
        fNy[write] = fNy[i];
        fNz[write] = fNz[i];
        fONx[write] = fONx[i];
        fONy[write] = fONy[i];
        fONz[write] = fONz[i];
      }
      write++;
    }
    faceCount = write;
  }

  if (surviving) {
    for (let i = 0; i < faceCount; i++) surviving.push(fSource[i]);
  }
  const out = new Array<number>(faceCount * 3);
  for (let i = 0, o = 0; i < faceCount; i++, o += 3) {
    out[o] = fA[i];
    out[o + 1] = fB[i];
    out[o + 2] = fC[i];
  }
  return out;
}

function simplifyIndexed(
  source: BufferGeometry,
  target: number,
): BufferGeometry {
  const sourceIndices = reduceMeshIndices(source, source.indices!, target);
  const remap = new Int32Array(source.vertexCount).fill(-1);
  const order = new Uint32Array(source.vertexCount);
  let orderCount = 0;
  const draw = new Uint32Array(sourceIndices.length);
  for (let i = 0; i < sourceIndices.length; i++) {
    const v = sourceIndices[i];
    let index = remap[v];
    if (index < 0) {
      index = orderCount++;
      order[index] = v;
      remap[v] = index;
    }
    draw[i] = index;
  }
  const outputIndices = createIndices(draw.length, orderCount);
  outputIndices.set(draw);
  return copyGeometryStreams(
    source,
    order.subarray(0, orderCount),
    outputIndices,
  );
}

/**
 * Simplifies a triangle surface using plane-quadric edge collapses to original
 * vertices. The requested count is a lower bound: boundaries, attribute seams,
 * sharp edges and topology constraints can prevent further reduction. Copies
 * all surviving vertex attributes, including skinning and morph streams.
 */
export function simplifyGeometry(
  source: BufferGeometry,
  targetTriangles: number,
): BufferGeometry {
  if (source.disposed)
    throw new TypeError("Cannot simplify a disposed geometry.");
  if (source.mode !== "triangles")
    throw new RangeError("Mesh simplification requires triangles.");
  if (!Number.isSafeInteger(targetTriangles) || targetTriangles < 0)
    throw new RangeError(
      "Target triangle count must be a nonnegative integer.",
    );
  if (source.indices) return simplifyIndexed(source, targetTriangles);
  const indexed = mergeVertices(source, 0);
  try {
    return simplifyIndexed(indexed, targetTriangles);
  } finally {
    indexed.dispose();
  }
}
