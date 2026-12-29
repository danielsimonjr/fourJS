/** Insertion-ordered directed waypoint A* (RFC 0007). No callbacks during search. */
import { FourError } from "@fourjs/core";
import { Vector3 } from "@fourjs/math";
import {
  validatePathQuery,
  type PathPlannerAdapter,
  type PathPlannerCapabilities,
  type PathQuery,
  type PlannedPath,
} from "./path-planning.js";
/** Heuristic weight in [0, 1]; zero selects Dijkstra. */
export interface WaypointGraphOptions {
  readonly heuristicWeight?: number;
}
interface Edge {
  to: number;
  cost: number;
}
function distanceCoords(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  const sq = dx * dx + dy * dy + dz * dz;
  const value = sq === Infinity ? Math.hypot(dx, dy, dz) : Math.sqrt(sq);
  if (!Number.isFinite(value))
    throw new RangeError("Waypoint distance exceeds finite precision (§85).");
  return value;
}

/** Nearest-node snapping followed by optimal A*, with insertion-order ties. */
export class WaypointGraphPlanner implements PathPlannerAdapter {
  readonly name = "fourJS:waypoint-graph";
  readonly version = "0.1.0";
  readonly capabilities: PathPlannerCapabilities = Object.freeze({
    families: ["waypoint"] as const,
    dimensions: ["2d", "3d"] as const,
    determinism: "same-runtime",
  });
  #nodeCount = 0;
  #coordCap = 0;
  #coordsX = new Float64Array(0);
  #coordsY = new Float64Array(0);
  #coordsZ = new Float64Array(0);
  readonly #edges: Edge[][] = [];
  #edgeCount = 0;
  #csrDirty = true;
  #csrOffsets = new Int32Array(0);
  #csrTo = new Int32Array(0);
  #csrCost = new Float64Array(0);

  // Reusable A* search scratch (stamped so queries pay O(1) reset).
  #scores = new Float64Array(0);
  #parents = new Int32Array(0);
  #seen = new Int32Array(0);
  #stamp = 0;

  // Reusable indexed 4-ary min-heap (each node appears at most once, so capacity === nodeCount).
  #heapNode = new Int32Array(0);
  #heapF = new Float64Array(0);
  #heapOrder = new Int32Array(0);
  #heapPos = new Int32Array(0);

  readonly #weight: number;
  #scale = 1;
  #disposed = false;

  constructor(options: WaypointGraphOptions = {}) {
    this.#weight = options.heuristicWeight ?? 1;
    if (!Number.isFinite(this.#weight) || this.#weight < 0 || this.#weight > 1)
      throw new RangeError("heuristicWeight must be in [0, 1] (§85).");
  }

  /** Copy a point and return its stable insertion index. */
  addNode(position: Vector3): number {
    this.#assertLive();
    validatePathQuery({ start: position, goal: position });
    const index = this.#nodeCount;
    if (index === this.#coordCap) {
      const nextCap = this.#coordCap === 0 ? 64 : this.#coordCap * 2;
      const nx = new Float64Array(nextCap);
      const ny = new Float64Array(nextCap);
      const nz = new Float64Array(nextCap);
      if (index > 0) {
        nx.set(this.#coordsX);
        ny.set(this.#coordsY);
        nz.set(this.#coordsZ);
      }
      this.#coordsX = nx;
      this.#coordsY = ny;
      this.#coordsZ = nz;
      this.#coordCap = nextCap;
    }
    this.#coordsX[index] = position.x;
    this.#coordsY[index] = position.y;
    this.#coordsZ[index] = position.z;
    this.#nodeCount = index + 1;
    this.#edges.push([]);
    this.#csrDirty = true;
    return index;
  }

  /** Add a directed edge. Arbitrary non-negative costs remain admissible. */
  addEdge(from: number, to: number, cost?: number): void {
    this.#assertLive();
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < 0 ||
      to < 0 ||
      from >= this.#nodeCount ||
      to >= this.#nodeCount
    )
      throw new RangeError("Edge indices must name existing nodes (§85).");
    const length = distanceCoords(
      this.#coordsX[from],
      this.#coordsY[from],
      this.#coordsZ[from],
      this.#coordsX[to],
      this.#coordsY[to],
      this.#coordsZ[to],
    );
    const value = cost ?? length;
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError("Edge cost must be finite and non-negative (§85).");
    // Euclidean distance alone overestimates cheap authored edges. This global
    // lower cost-per-distance bound preserves A* optimality, including zero costs.
    if (length > 0) this.#scale = Math.min(this.#scale, value / length);
    this.#edges[from].push({ to, cost: value });
    this.#edgeCount += 1;
    this.#csrDirty = true;
  }

  #ensureCsr(): void {
    if (!this.#csrDirty) return;
    const n = this.#nodeCount;
    const m = this.#edgeCount;
    const offsets =
      this.#csrOffsets.length === n + 1
        ? this.#csrOffsets
        : new Int32Array(n + 1);
    const to = this.#csrTo.length >= m ? this.#csrTo : new Int32Array(m);
    const cost =
      this.#csrCost.length >= m ? this.#csrCost : new Float64Array(m);
    let cursor = 0;
    for (let i = 0; i < n; i += 1) {
      offsets[i] = cursor;
      const list = this.#edges[i];
      for (let j = 0; j < list.length; j += 1) {
        const edge = list[j];
        to[cursor] = edge.to;
        cost[cursor] = edge.cost;
        cursor += 1;
      }
    }
    offsets[n] = cursor;
    this.#csrOffsets = offsets;
    this.#csrTo = to;
    this.#csrCost = cost;
    this.#csrDirty = false;
  }

  #ensureSearchBuffers(n: number): void {
    if (this.#scores.length < n) {
      this.#scores = new Float64Array(n);
      this.#parents = new Int32Array(n);
      this.#seen = new Int32Array(n);
      this.#heapNode = new Int32Array(n);
      this.#heapF = new Float64Array(n);
      this.#heapOrder = new Int32Array(n);
      this.#heapPos = new Int32Array(n);
      this.#stamp = 0;
    }
  }

  plan(query: PathQuery): PlannedPath | null {
    validatePathQuery(query);
    this.#assertLive();
    const n = this.#nodeCount;
    if (n === 0) return null;
    const start = this.#nearest(query.start);
    const goal = this.#nearest(query.goal);
    if (start === goal) return null;

    this.#ensureCsr();
    this.#ensureSearchBuffers(n);

    if (this.#stamp >= 0x7ffffffe) {
      this.#seen.fill(0);
      this.#stamp = 0;
    }
    const stamp = ++this.#stamp;

    const cost = runAstar(
      start,
      goal,
      this.#coordsX,
      this.#coordsY,
      this.#coordsZ,
      this.#csrOffsets,
      this.#csrTo,
      this.#csrCost,
      this.#scores,
      this.#parents,
      this.#seen,
      this.#heapNode,
      this.#heapF,
      this.#heapOrder,
      this.#heapPos,
      stamp,
      this.#weight * this.#scale,
      query.maxExpansions ?? Infinity,
    );
    if (cost < 0) return null;

    const cx = this.#coordsX;
    const cy = this.#coordsY;
    const cz = this.#coordsZ;
    const parents = this.#parents;
    let len = 0;
    for (let cur = goal; cur !== -1; cur = parents[cur]) len += 1;
    const points = new Array<Vector3>(len);
    let idx = len - 1;
    for (let cur = goal; cur !== -1; cur = parents[cur]) {
      points[idx--] = new Vector3(cx[cur], cy[cur], cz[cur]);
    }
    return Object.freeze({
      planner: this.name,
      cost,
      waypoints: Object.freeze(points),
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#nodeCount = 0;
    this.#coordCap = 0;
    this.#coordsX = new Float64Array(0);
    this.#coordsY = new Float64Array(0);
    this.#coordsZ = new Float64Array(0);
    this.#edges.length = 0;
    this.#edgeCount = 0;
    this.#csrDirty = true;
    this.#csrOffsets = new Int32Array(0);
    this.#csrTo = new Int32Array(0);
    this.#csrCost = new Float64Array(0);
    this.#scores = new Float64Array(0);
    this.#parents = new Int32Array(0);
    this.#seen = new Int32Array(0);
    this.#heapNode = new Int32Array(0);
    this.#heapF = new Float64Array(0);
    this.#heapOrder = new Int32Array(0);
    this.#heapPos = new Int32Array(0);
  }

  #assertLive(): void {
    if (this.#disposed)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Waypoint planner is disposed.",
      );
  }

  #nearest(point: Vector3): number {
    const px = point.x;
    const py = point.y;
    const pz = point.z;
    const cx = this.#coordsX;
    const cy = this.#coordsY;
    const cz = this.#coordsZ;
    const n = this.#nodeCount;
    let best = -1;
    let bestSq = Infinity;
    for (let i = 0; i < n; i += 1) {
      const dx = px - cx[i];
      const dy = py - cy[i];
      const dz = pz - cz[i];
      const sq = dx * dx + dy * dy + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        best = i;
        if (sq === 0) return i;
      } else if (sq === Infinity) {
        // Handle >1e154 coordinate overflow via hypot to preserve §85 validation.
        const d = Math.hypot(dx, dy, dz);
        if (!Number.isFinite(d)) {
          throw new RangeError(
            "Waypoint distance exceeds finite precision (§85).",
          );
        }
        if (best === -1 || d < Math.sqrt(bestSq)) {
          bestSq = d * d;
          best = i;
        }
      }
    }
    return best;
  }
}

/**
 * Standalone indexed 4-ary min-heap A* over flat CSR and coordinate arrays.
 * Returns the optimal path cost, or `-1` when unreachable or `maxExpansions`
 * is exhausted.
 */
function runAstar(
  start: number,
  goal: number,
  cx: Float64Array,
  cy: Float64Array,
  cz: Float64Array,
  csrOffsets: Int32Array,
  csrTo: Int32Array,
  csrCost: Float64Array,
  scores: Float64Array,
  parents: Int32Array,
  seen: Int32Array,
  heapNode: Int32Array,
  heapF: Float64Array,
  heapOrder: Int32Array,
  heapPos: Int32Array,
  stamp: number,
  hFactor: number,
  maxExpansions: number,
): number {
  const gx = cx[goal];
  const gy = cy[goal];
  const gz = cz[goal];
  const useHeuristic = hFactor > 0;
  const startH = useHeuristic
    ? hFactor * distanceCoords(cx[start], cy[start], cz[start], gx, gy, gz)
    : 0;

  seen[start] = stamp;
  scores[start] = 0;
  parents[start] = -1;
  heapNode[0] = start;
  heapF[0] = startH;
  heapOrder[0] = 0;
  heapPos[start] = 0;

  let heapSize = 1;
  let order = 1;
  let pops = 0;

  while (heapSize > 0) {
    if (pops++ >= maxExpansions) return -1;

    const u = heapNode[0];
    const uG = scores[u];
    heapPos[u] = -1;
    heapSize -= 1;
    if (heapSize > 0) {
      const lastNode = heapNode[heapSize];
      const lastF = heapF[heapSize];
      const lastOrder = heapOrder[heapSize];
      let i = 0;
      for (;;) {
        const c0 = (i << 2) + 1;
        if (c0 >= heapSize) break;
        let best = c0;
        let bestF = heapF[c0];
        let bestOrd = heapOrder[c0];
        const endC = c0 + 4 < heapSize ? c0 + 4 : heapSize;
        for (let c = c0 + 1; c < endC; c += 1) {
          const cf = heapF[c];
          if (cf < bestF || (cf === bestF && heapOrder[c] < bestOrd)) {
            best = c;
            bestF = cf;
            bestOrd = heapOrder[c];
          }
        }
        if (!(bestF < lastF || (bestF === lastF && bestOrd < lastOrder))) {
          break;
        }
        const bn = heapNode[best];
        heapNode[i] = bn;
        heapF[i] = bestF;
        heapOrder[i] = bestOrd;
        heapPos[bn] = i;
        i = best;
      }
      heapNode[i] = lastNode;
      heapF[i] = lastF;
      heapOrder[i] = lastOrder;
      heapPos[lastNode] = i;
    }

    if (u === goal) return uG;

    const end = csrOffsets[u + 1];
    for (let e = csrOffsets[u]; e < end; e += 1) {
      const to = csrTo[e];
      const g = uG + csrCost[e];
      const isSeen = seen[to] === stamp;
      if (isSeen && g >= scores[to]) continue;
      seen[to] = stamp;
      scores[to] = g;
      parents[to] = u;

      let f = g;
      if (useHeuristic) {
        const dx = cx[to] - gx;
        const dy = cy[to] - gy;
        const dz = cz[to] - gz;
        const sq = dx * dx + dy * dy + dz * dz;
        const d = sq === Infinity ? Math.hypot(dx, dy, dz) : Math.sqrt(sq);
        if (!Number.isFinite(d)) {
          throw new RangeError(
            "Waypoint distance exceeds finite precision (§85).",
          );
        }
        f = g + hFactor * d;
      }

      const ord = order++;
      let i = isSeen && heapPos[to] >= 0 ? heapPos[to] : heapSize++;
      while (i > 0) {
        const p = (i - 1) >>> 2;
        const pf = heapF[p];
        if (!(f < pf || (f === pf && ord < heapOrder[p]))) break;
        const pn = heapNode[p];
        heapNode[i] = pn;
        heapF[i] = pf;
        heapOrder[i] = heapOrder[p];
        heapPos[pn] = i;
        i = p;
      }
      heapNode[i] = to;
      heapF[i] = f;
      heapOrder[i] = ord;
      heapPos[to] = i;
    }
  }
  return -1;
}
