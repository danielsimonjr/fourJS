import { StaticBoxQuery, type StaticBoxContact } from "./static-box-query.js";
import { FourError } from "@fourjs/core";
import {
  Vector3,
  Box3,
  CapsuleTriangleContact,
  Triangle,
  capsuleTriangleContact,
  type Capsule,
  type Matrix4,
  type OBB,
} from "@fourjs/math";
import {
  createPreparedRay,
  encodeTriangleSide,
  intersectTrianglePrepared,
  prepareRay,
  validateTriangleDrawRange,
  type PickableTriangles,
  type TrianglePickSurface,
  type TrianglePickSide,
} from "./triangle-data.js";

/** Volume or ray that tests a hierarchy node's axis-aligned bounds. */
export type TriangleCandidateQuery =
  Pick<Box3, "intersectsBox"> | Pick<OBB, "intersectsBox3">;

/** Deepest triangle contact of a capsule with a static mesh. All vectors are in the capsule's space. */
export class StaticMeshContact extends CapsuleTriangleContact {
  /** Triangle ordinal in the original indexed or nonindexed draw order. */
  triangleIndex = -1;
}

const nodeBounds = new Box3(),
  capsuleBounds = new Box3();
const triangle = new Triangle(),
  candidate = new CapsuleTriangleContact();

/** Reusable iterative BVH traversal stacks (write-before-read, non-reentrant). */
let stackNodes = new Int32Array(64);
let stackDist = new Float64Array(64);
const scratchRay = createPreparedRay();

/**
 * In-place quickselect on `order[start..end)` placing the `mid`-th smallest
 * element (by `bounds[i*6 + axis] + bounds[i*6 + axis + 3]`, tie-broken by
 * triangle index `i`) at index `mid`, partitioning `<` left and `>` right in
 * O(n) average time instead of O(n log n) full sorting per BVH level.
 */
function partitionMedian(
  order: Uint32Array,
  bounds: Float64Array,
  start: number,
  end: number,
  mid: number,
  axis: number,
): void {
  let lo = start;
  let hi = end - 1;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    // Median-of-three pivot selection avoids quadratic worst-case on sorted meshes.
    const a = order[lo];
    const b = order[m];
    const c = order[hi];
    const ca = bounds[a * 6 + axis] + bounds[a * 6 + axis + 3];
    const cb = bounds[b * 6 + axis] + bounds[b * 6 + axis + 3];
    const cc = bounds[c * 6 + axis] + bounds[c * 6 + axis + 3];
    let pivotIdx: number;
    if (ca < cb || (ca === cb && a < b)) {
      if (cb < cc || (cb === cc && b < c)) pivotIdx = m;
      else if (ca < cc || (ca === cc && a < c)) pivotIdx = hi;
      else pivotIdx = lo;
    } else {
      if (ca < cc || (ca === cc && a < c)) pivotIdx = lo;
      else if (cb < cc || (cb === cc && b < c)) pivotIdx = hi;
      else pivotIdx = m;
    }
    const pivotId = order[pivotIdx];
    const pivotVal = bounds[pivotId * 6 + axis] + bounds[pivotId * 6 + axis + 3];
    // Move pivot to hi
    order[pivotIdx] = order[hi];
    order[hi] = pivotId;

    let store = lo;
    for (let i = lo; i < hi; i += 1) {
      const id = order[i];
      const val = bounds[id * 6 + axis] + bounds[id * 6 + axis + 3];
      if (val < pivotVal || (val === pivotVal && id < pivotId)) {
        const tmp = order[store];
        order[store] = id;
        order[i] = tmp;
        store += 1;
      }
    }
    order[hi] = order[store];
    order[store] = pivotId;
    if (store === mid) return;
    if (store < mid) lo = store + 1;
    else hi = store - 1;
  }
}

/** Fast exact slab test against flat BVH node bounds `bounds[o..o+5]`. */
function slabRayBox(
  bounds: Float64Array,
  o: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  invDx: number,
  invDy: number,
  invDz: number,
): number {
  const minX = bounds[o];
  const maxX = bounds[o + 3];
  let entry = 0;
  let exit = Infinity;
  if (dx === 0) {
    if (!(ox >= minX && ox <= maxX)) return -1;
  } else {
    const a = (minX - ox) * invDx;
    const b = (maxX - ox) * invDx;
    const lo = a < b ? a : b;
    const hi = a > b ? a : b;
    if (lo > entry) entry = lo;
    if (hi < exit) exit = hi;
  }
  const minY = bounds[o + 1];
  const maxY = bounds[o + 4];
  if (dy === 0) {
    if (!(oy >= minY && oy <= maxY)) return -1;
  } else {
    const a = (minY - oy) * invDy;
    const b = (maxY - oy) * invDy;
    const lo = a < b ? a : b;
    const hi = a > b ? a : b;
    if (lo > entry) entry = lo;
    if (hi < exit) exit = hi;
  }
  const minZ = bounds[o + 2];
  const maxZ = bounds[o + 5];
  if (dz === 0) {
    if (!(oz >= minZ && oz <= maxZ)) return -1;
  } else {
    const a = (minZ - oz) * invDz;
    const b = (maxZ - oz) * invDz;
    const lo = a < b ? a : b;
    const hi = a > b ? a : b;
    if (lo > entry) entry = lo;
    if (hi < exit) exit = hi;
  }
  if (!(entry <= exit && exit >= 0)) return -1;
  const t = entry >= 0 ? entry : exit;
  return Number.isFinite(t) ? t : -1;
}

/**
 * A local-space bounding volume hierarchy for picking a static triangle mesh.
 * Construction snapshots the supplied arrays. Share the index across transformed
 * instances, and construct a new one when the mesh's local vertices change.
 */
export class StaticTriangleIndex {
  #boxes?: StaticBoxQuery;
  readonly #triangles: PickableTriangles;
  readonly #order: Uint32Array;
  /** Flat node AABBs: 6 doubles per node `[minX, minY, minZ, maxX, maxY, maxZ]`. */
  readonly #nodeBounds: Float64Array;
  /** For internal nodes: left child index. For leaf nodes: triangle `start` in `#order`. */
  readonly #leftOrStart: Int32Array;
  /** For internal nodes: right child index (`>= 0`). For leaf nodes: `~end` (`< 0`). */
  readonly #rightOrEnd: Int32Array;
  #lastTriangleTests = 0;

  /** Number of nonempty bounding boxes in the hierarchy, including the root. */
  readonly nodeCount: number;

  /** Builds a median-split hierarchy with at most eight triangles per leaf. */
  constructor(source: PickableTriangles) {
    const { positions, indices } = source;
    const posLen = positions.length;
    const vertCount = posLen / 3;
    const corners = indices !== undefined ? indices.length : vertCount;
    if (posLen % 3 !== 0 || corners % 3 !== 0) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Static triangle picking requires finite position triples and complete triangles with valid vertex indices.",
      );
    }
    if (indices !== undefined) {
      for (let i = 0; i < corners; i += 1) {
        if (indices[i] >= vertCount) {
          throw new FourError(
            "INVALID_APPLICATION_STATE",
            "Static triangle picking requires finite position triples and complete triangles with valid vertex indices.",
          );
        }
      }
    }
    for (let i = 0; i < posLen; i += 1) {
      if (!Number.isFinite(positions[i])) {
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "Static triangle picking requires finite position triples and complete triangles with valid vertex indices.",
        );
      }
    }

    const snapPos = positions.slice();
    const snapIdx = indices?.slice();
    this.#triangles = {
      drawRange: source.drawRange,
      positions: snapPos,
      indices: snapIdx,
    };
    const count = corners / 3;
    const order = new Uint32Array(count);
    for (let i = 0; i < count; i += 1) order[i] = i;
    this.#order = order;

    if (count === 0) {
      this.#nodeBounds = new Float64Array([
        Infinity,
        Infinity,
        Infinity,
        -Infinity,
        -Infinity,
        -Infinity,
      ]);
      this.#leftOrStart = new Int32Array([0]);
      this.#rightOrEnd = new Int32Array([~0]);
      this.nodeCount = 0;
      return;
    }

    // Bounds are needed only while constructing the tree.
    const triBounds = new Float64Array(count * 6);
    if (snapIdx !== undefined) {
      for (let i = 0, c = 0, o = 0; i < count; i += 1, c += 3, o += 6) {
        const ia = snapIdx[c] * 3;
        const ib = snapIdx[c + 1] * 3;
        const ic = snapIdx[c + 2] * 3;
        const ax = snapPos[ia],
          ay = snapPos[ia + 1],
          az = snapPos[ia + 2];
        const bx = snapPos[ib],
          by = snapPos[ib + 1],
          bz = snapPos[ib + 2];
        const cx = snapPos[ic],
          cy = snapPos[ic + 1],
          cz = snapPos[ic + 2];
        triBounds[o] = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx;
        triBounds[o + 1] = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy;
        triBounds[o + 2] = az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz;
        triBounds[o + 3] = ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx;
        triBounds[o + 4] = ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy;
        triBounds[o + 5] = az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz;
      }
    } else {
      for (let i = 0, p = 0, o = 0; i < count; i += 1, p += 9, o += 6) {
        const ax = snapPos[p],
          ay = snapPos[p + 1],
          az = snapPos[p + 2];
        const bx = snapPos[p + 3],
          by = snapPos[p + 4],
          bz = snapPos[p + 5];
        const cx = snapPos[p + 6],
          cy = snapPos[p + 7],
          cz = snapPos[p + 8];
        triBounds[o] = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx;
        triBounds[o + 1] = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy;
        triBounds[o + 2] = az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz;
        triBounds[o + 3] = ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx;
        triBounds[o + 4] = ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy;
        triBounds[o + 5] = az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz;
      }
    }

    // Upper bound on BVH node count with leaf threshold 8.
    const maxNodes = Math.max(1, count * 2);
    const nodeBoundsBuf = new Float64Array(maxNodes * 6);
    const leftOrStart = new Int32Array(maxNodes);
    const rightOrEnd = new Int32Array(maxNodes);
    let nodes = 0;

    const build = (start: number, end: number): number => {
      const idx = nodes++;
      let minX = Infinity,
        minY = Infinity,
        minZ = Infinity;
      let maxX = -Infinity,
        maxY = -Infinity,
        maxZ = -Infinity;
      for (let k = start; k < end; k += 1) {
        const at = order[k] * 6;
        const b0 = triBounds[at];
        const b1 = triBounds[at + 1];
        const b2 = triBounds[at + 2];
        const b3 = triBounds[at + 3];
        const b4 = triBounds[at + 4];
        const b5 = triBounds[at + 5];
        if (b0 < minX) minX = b0;
        if (b1 < minY) minY = b1;
        if (b2 < minZ) minZ = b2;
        if (b3 > maxX) maxX = b3;
        if (b4 > maxY) maxY = b4;
        if (b5 > maxZ) maxZ = b5;
      }
      const bo = idx * 6;
      nodeBoundsBuf[bo] = minX;
      nodeBoundsBuf[bo + 1] = minY;
      nodeBoundsBuf[bo + 2] = minZ;
      nodeBoundsBuf[bo + 3] = maxX;
      nodeBoundsBuf[bo + 4] = maxY;
      nodeBoundsBuf[bo + 5] = maxZ;

      if (end - start > 8) {
        const ex = maxX - minX;
        const ey = maxY - minY;
        const ez = maxZ - minZ;
        const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
        const mid = start + ((end - start) >>> 1);
        partitionMedian(order, triBounds, start, end, mid, axis);
        leftOrStart[idx] = build(start, mid);
        rightOrEnd[idx] = build(mid, end);
      } else {
        leftOrStart[idx] = start;
        rightOrEnd[idx] = ~end;
      }
      return idx;
    };

    build(0, count);
    this.#nodeBounds = nodeBoundsBuf.subarray(0, nodes * 6);
    this.#leftOrStart = leftOrStart.subarray(0, nodes);
    this.#rightOrEnd = rightOrEnd.subarray(0, nodes);
    this.nodeCount = nodes;
  }

  /**
   * Visits nonempty local bounds in depth-first order, starting at depth zero.
   * The callback receives a reusable box. Clone it to retain a snapshot.
   */
  forEachBounds(
    visit: (box: Box3, depth: number, leaf: boolean) => void,
  ): void {
    if (!this.nodeCount) return;
    const box = new Box3();
    const bounds = this.#nodeBounds;
    const leftOrStart = this.#leftOrStart;
    const rightOrEnd = this.#rightOrEnd;
    const walk = (idx: number, depth: number): void => {
      const o = idx * 6;
      box.min.set(bounds[o], bounds[o + 1], bounds[o + 2]);
      box.max.set(bounds[o + 3], bounds[o + 4], bounds[o + 5]);
      const right = rightOrEnd[idx];
      const isLeaf = right < 0;
      visit(box, depth, isLeaf);
      if (!isLeaf) {
        walk(leftOrStart[idx], depth + 1);
        walk(right, depth + 1);
      }
    };
    walk(0, 0);
  }

  /** Visits each candidate face once. Leaf boxes are conservative, so the caller performs its own
   * exact triangle test. The optional translation places both bounds and vertices in query space.
   * The triangle is reused for this traversal; clone it to retain its vertices.
   */
  forEachCandidate(
    query: TriangleCandidateQuery,
    visit: (triangle: Triangle, faceIndex: number) => void,
    translation?: Vector3,
  ): void {
    if (!this.nodeCount) return;
    const bounds = new Box3(),
      face = new Triangle(),
      { positions, indices } = this.#triangles;
    const nodeBoundsBuf = this.#nodeBounds;
    const leftOrStart = this.#leftOrStart;
    const rightOrEnd = this.#rightOrEnd;
    const order = this.#order;
    const read = (out: Vector3, corner: number) => {
      out.fromArray(positions, 3 * (indices?.[corner] ?? corner));
      if (translation) out.add(translation);
    };
    const walk = (idx: number): void => {
      const o = idx * 6;
      bounds.min.set(
        nodeBoundsBuf[o],
        nodeBoundsBuf[o + 1],
        nodeBoundsBuf[o + 2],
      );
      bounds.max.set(
        nodeBoundsBuf[o + 3],
        nodeBoundsBuf[o + 4],
        nodeBoundsBuf[o + 5],
      );
      if (translation) bounds.translate(translation);
      if (
        !("intersectsBox" in query
          ? query.intersectsBox(bounds)
          : query.intersectsBox3(bounds))
      )
        return;
      const right = rightOrEnd[idx];
      if (right >= 0) {
        walk(leftOrStart[idx]);
        walk(right);
        return;
      }
      const start = leftOrStart[idx];
      const end = ~right;
      for (let i = start; i < end; i++) {
        const index = order[i],
          corner = 3 * index;
        read(face.a, corner);
        read(face.b, corner + 1);
        read(face.c, corner + 2);
        visit(face, index);
      }
    };
    walk(0);
  }
  /** Number of exact triangle tests performed by the most recent query. */
  get lastTriangleTests(): number {
    return this.#lastTriangleTests;
  }

  /** Returns the nearest forward hit parameter or -1. Direction may be non-unit. The optional [start, end) interval is in index or vertex elements. On a hit, optionally writes its source triangle and weights. */
  intersectRay(
    origin: Vector3,
    direction: Vector3,
    surface?: TrianglePickSurface,
    side: TrianglePickSide = "double",
    start = 0,
    end = Infinity,
  ): number {
    if (
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !(Number.isSafeInteger(end) || end === Infinity)
    )
      throw new RangeError(
        "Triangle query intervals require a nonnegative integral start and an integral or infinite end.",
      );
    this.#lastTriangleTests = 0;
    if (this.nodeCount === 0) return -1;
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;
    if (
      !(
        ox === ox &&
        oy === oy &&
        oz === oz &&
        dx === dx &&
        dy === dy &&
        dz === dz
      )
    ) {
      return -1;
    }
    const invDx = dx === 0 ? 0 : 1 / dx;
    const invDy = dy === 0 ? 0 : 1 / dy;
    const invDz = dz === 0 ? 0 : 1 / dz;
    const bounds = this.#nodeBounds;
    if (slabRayBox(bounds, 0, ox, oy, oz, dx, dy, dz, invDx, invDy, invDz) < 0)
      return -1;
    const range = this.#triangles.drawRange;
    if (range) {
      validateTriangleDrawRange(range);
      start = Math.max(start, range.start);
      end = Math.min(end, range.start + range.count);
    }
    end = Math.min(end, this.#order.length * 3);
    const ray = scratchRay;
    if (!prepareRay(origin, direction, ray)) return -1;
    const sideCode = encodeTriangleSide(side);
    const { positions, indices } = this.#triangles;

    if (start % 3 !== 0) {
      // A shifted draw assembles different triples from the indexed BVH leaves.
      let best = Infinity;
      let tests = 0;
      for (let corner = start; corner + 2 < end; corner += 3) {
        tests += 1;
        const t = intersectTrianglePrepared(
          ray,
          positions,
          indices,
          corner,
          surface,
          best,
          sideCode,
        );
        if (t >= 0 && t < best) best = t;
      }
      this.#lastTriangleTests = tests;
      return best === Infinity ? -1 : best;
    }

    const leftOrStart = this.#leftOrStart;
    const rightOrEnd = this.#rightOrEnd;
    const order = this.#order;
    const fullRange = start === 0 && end === order.length * 3;
    let best = Infinity;
    let tests = 0;
    let sp = 1;
    stackNodes[0] = 0;
    stackDist[0] = 0;

    while (sp > 0) {
      sp -= 1;
      if (stackDist[sp] > best) continue;
      const nodeIdx = stackNodes[sp];
      const right = rightOrEnd[nodeIdx];
      if (right >= 0) {
        const left = leftOrStart[nodeIdx];
        const t1 = slabRayBox(
          bounds,
          left * 6,
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          invDx,
          invDy,
          invDz,
        );
        const t2 = slabRayBox(
          bounds,
          right * 6,
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          invDx,
          invDy,
          invDz,
        );
        const hit1 = t1 >= 0 && t1 <= best;
        const hit2 = t2 >= 0 && t2 <= best;
        if (hit1 && hit2) {
          if (sp + 2 > stackNodes.length) {
            const next = new Int32Array(stackNodes.length * 2);
            next.set(stackNodes);
            stackNodes = next;
            const nextD = new Float64Array(stackDist.length * 2);
            nextD.set(stackDist);
            stackDist = nextD;
          }
          if (t1 <= t2) {
            stackNodes[sp] = right;
            stackDist[sp] = t2;
            stackNodes[sp + 1] = left;
            stackDist[sp + 1] = t1;
          } else {
            stackNodes[sp] = left;
            stackDist[sp] = t1;
            stackNodes[sp + 1] = right;
            stackDist[sp + 1] = t2;
          }
          sp += 2;
        } else if (hit1) {
          stackNodes[sp] = left;
          stackDist[sp] = t1;
          sp += 1;
        } else if (hit2) {
          stackNodes[sp] = right;
          stackDist[sp] = t2;
          sp += 1;
        }
      } else {
        const leafStart = leftOrStart[nodeIdx];
        const leafEnd = ~right;
        if (fullRange) {
          for (let k = leafStart; k < leafEnd; k += 1) {
            tests += 1;
            const t = intersectTrianglePrepared(
              ray,
              positions,
              indices,
              order[k] * 3,
              surface,
              best,
              sideCode,
            );
            if (t >= 0 && t < best) best = t;
          }
        } else {
          for (let k = leafStart; k < leafEnd; k += 1) {
            const corner = order[k] * 3;
            if (corner < start || corner + 2 >= end) continue;
            tests += 1;
            const t = intersectTrianglePrepared(
              ray,
              positions,
              indices,
              corner,
              surface,
              best,
              sideCode,
            );
            if (t >= 0 && t < best) best = t;
          }
        }
      }
    }

    this.#lastTriangleTests = tests;
    return best === Infinity ? -1 : best;
  }

  /**
   * Finds the deepest individual triangle contact. Ties select the lower source
   * triangle ordinal. The optional affine matrix maps mesh vertices into the
   * capsule's space, including shear, reflection and singular transforms.
   * On a miss the supplied contact is left untouched.
   */
  intersectCapsule(
    capsule: Capsule,
    out: StaticMeshContact,
    worldMatrix?: Matrix4,
  ): StaticMeshContact | null {
    this.#lastTriangleTests = 0;
    if (capsule.radius < 0 || this.nodeCount === 0) return null;
    capsule.getBoundingBox(capsuleBounds);
    let best = -1,
      bestIndex = Infinity;
    const { positions, indices } = this.#triangles;
    const nodeBoundsBuf = this.#nodeBounds;
    const leftOrStart = this.#leftOrStart;
    const rightOrEnd = this.#rightOrEnd;
    const order = this.#order;
    const read = (v: Vector3, corner: number) => {
      v.fromArray(positions, 3 * (indices?.[corner] ?? corner));
      if (worldMatrix) v.applyMatrix4(worldMatrix);
    };
    const visit = (idx: number): void => {
      const o = idx * 6;
      nodeBounds.min.set(
        nodeBoundsBuf[o],
        nodeBoundsBuf[o + 1],
        nodeBoundsBuf[o + 2],
      );
      nodeBounds.max.set(
        nodeBoundsBuf[o + 3],
        nodeBoundsBuf[o + 4],
        nodeBoundsBuf[o + 5],
      );
      if (worldMatrix) nodeBounds.applyMatrix4(worldMatrix);
      if (
        !capsuleBounds.intersectsBox(nodeBounds) ||
        !capsule.intersectsBox(nodeBounds)
      )
        return;
      const right = rightOrEnd[idx];
      if (right >= 0) {
        visit(leftOrStart[idx]);
        visit(right);
        return;
      }
      const start = leftOrStart[idx];
      const end = ~right;
      for (let i = start; i < end; i++) {
        const index = order[i],
          first = index * 3;
        read(triangle.a, first);
        read(triangle.b, first + 1);
        read(triangle.c, first + 2);
        this.#lastTriangleTests++;
        if (
          capsuleTriangleContact(capsule, triangle, candidate) &&
          (candidate.depth > best ||
            (candidate.depth === best && index < bestIndex))
        ) {
          best = candidate.depth;
          bestIndex = index;
          out.copy(candidate);
          out.triangleIndex = index;
        }
      }
    };
    visit(0);
    return best < 0 ? null : out;
  }

  /** Writes the deepest single contact between a local box and this static mesh. */
  intersectBox(box: Box3, out: StaticBoxContact): StaticBoxContact | null {
    return this.#queryBox(box, out) ? out : null;
  }
  /** Writes the ordered r187 Octree correction, returning true for penetrating or touching boxes. */
  resolveBox(box: Box3, translation: Vector3): boolean {
    return this.#queryBox(box.clone(), translation);
  }
  #queryBox(box: Box3, out: StaticBoxContact | Vector3): boolean {
    const boxes = (this.#boxes ??= new StaticBoxQuery(this.#triangles));
    const hit = boxes.query(box, out);
    this.#lastTriangleTests = boxes.lastTriangleTests;
    return hit;
  }
}
