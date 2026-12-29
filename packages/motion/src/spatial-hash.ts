/**
 * Uniform-grid spatial hash for radius neighbour queries (§12 flocking, §36
 * particles; plan WP-8.2 / P9).
 *
 * Steering's flocking behaviours take an `Iterable<SteeringNeighbor>` and
 * deliberately know nothing about how that set was built — brute force, a
 * physics broadphase, or this index. The hash lives here, beside steering, as
 * the optional **O(n)** neighbour source those behaviours were staged against.
 *
 * ```ts
 * const hash = new SpatialHash<SteeringNeighbor>({ cellSize: 4 });
 * for (let i = 0; i < agents.length; i += 1) {
 *   const agent = agents[i];
 *   hash.insert(i, agent.position.x, agent.position.y, agent.position.z, agent);
 * }
 *
 * const neighbors: SteeringNeighbor[] = [];
 * hash.query(agent.position.x, agent.position.y, agent.position.z, 8, neighbors, i);
 * separation(agent, neighbors, acceleration);
 * ```
 *
 * ## Cell size (decision, WP-8.2)
 *
 * {@link SpatialHashOptions.cellSize} is the edge length of each cubic cell in
 * world units. It must be **finite and strictly positive**; there is no default
 * because the right value depends on neighbour radius and density (steering
 * typically sets it to roughly the query radius; particle workloads may tune it
 * per emitter). Cells are addressed with `floor(coordinate / cellSize)` so
 * negative coordinates behave predictably.
 *
 * ## Rebuild policy (decision, WP-8.2)
 *
 * The index is **explicit**: callers {@link SpatialHash.clear} and re-
 * {@link SpatialHash.insert} each frame, or call {@link SpatialHash.update} when
 * only positions move. There is no automatic subscription to a scene graph or
 * particle pool — that would freeze ownership and rebuild timing before §112
 * workloads exist to size them against.
 *
 * ## Query order and determinism (§33, plan P8-3)
 *
 * {@link SpatialHash.query} returns matches in **insertion order** — the order
 * of successful `insert` calls since the last `clear`, with re-inserting the
 * same key preserving its original slot. Cell traversal during a query is fixed
 * (ascending `x`, then `y`, then `z` cell indices), but ties are broken by that
 * insertion order, not by key or distance, so two runs with the same insert
 * sequence and positions produce bit-identical neighbour lists for steering.
 *
 * ## Allocation (§7b, plan D7)
 *
 * After construction, `insert`, `update`, `remove`, and `query` allocate nothing
 * on the hot path when the caller supplies reusable `out` arrays. `clear` retains
 * bucket storage for reuse. The constructor may allocate from `capacityHint`.
 */

/** Options for {@link SpatialHash}. */
export interface SpatialHashOptions {
  /**
   * Cubic cell edge length in world units. Must be finite and strictly positive.
   */
  cellSize: number;
  /**
   * Hint for the initial number of entries. Optional; defaults to `0`.
   */
  capacityHint?: number;
}

/** One indexed entry stored in a {@link SpatialHash}. */
export interface SpatialHashEntry<T> {
  /** Caller-owned key; typically a pool index or agent id. */
  readonly key: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Payload stored at insert time — often the agent record itself. */
  readonly data: T;
}

/** Internal record backing a stored entry. */
interface StoredEntry<T> {
  key: number;
  x: number;
  y: number;
  z: number;
  data: T;
  /** Monotonic insertion sequence used for deterministic query ordering. */
  order: number;
  /** Cached cell coordinates and bucket key for O(1) update/remove. */
  ix: number;
  iy: number;
  iz: number;
  bucketKey: number;
}

function assertCellSize(cellSize: number): void {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError(
      `SpatialHash cellSize must be finite and > 0, got ${cellSize}`,
    );
  }
}

function cellIndex(coordinate: number, cellSize: number): number {
  return Math.floor(coordinate / cellSize);
}

/** Per-axis mask: 17 bits x 3 axes = 51 bits, exact in a double. */
const CELL_MASK = 0x1ffff;
const CELL_SPAN = 131072;

/**
 * Numeric bucket key (allocation-free, unlike a string key). Each axis index is
 * masked to 17 bits, so the key is an integer in `[0, 2^51)`.
 * Wrap behaviour: cells whose indices differ by a multiple of 131072 on every
 * axis share a bucket. That is **correct**, never lossy: every query re-checks
 * the squared distance of each candidate and sorts matches by insertion order,
 * so bucket composition cannot change a result's content or order.
 */
function cellKey(ix: number, iy: number, iz: number): number {
  return (
    ((ix & CELL_MASK) * CELL_SPAN + (iy & CELL_MASK)) * CELL_SPAN +
    (iz & CELL_MASK)
  );
}

function byOrder(a: { order: number }, b: { order: number }): number {
  return a.order - b.order;
}

function sortMatches<T>(matches: StoredEntry<T>[]): StoredEntry<T>[] {
  const len = matches.length;
  if (len <= 1) {
    return matches;
  }
  if (len <= 32) {
    for (let i = 1; i < len; i += 1) {
      const item = matches[i];
      const order = item.order;
      let j = i - 1;
      while (j >= 0 && matches[j].order > order) {
        matches[j + 1] = matches[j];
        j -= 1;
      }
      matches[j + 1] = item;
    }
    return matches;
  }
  return matches.sort(byOrder);
}

/**
 * Flat open-addressed hash table for integer cell keys (0..2^51-1) -> entry buckets.
 * Uses a monotonic stamp so `clear()` is O(usedBuckets) with zero allocations.
 */
const EMPTY_KEY = -1;

function hashCellKey(ix: number, iy: number, iz: number): number {
  let h =
    (Math.imul(ix, 73856093) ^
      Math.imul(iy, 19349663) ^
      Math.imul(iz, 83492791)) |
    0;
  h ^= h >>> 16;
  return h;
}

/**
 * Fixed-capacity uniform grid for radius neighbour queries.
 *
 * Generic over the payload type stored at each key — {@link SteeringNeighbor}
 * for flocking, a pool index wrapper for particles, or `undefined` when only
 * positions matter.
 */
export class SpatialHash<T> {
  /** Cubic cell edge length in world units. */
  readonly cellSize: number;

  /** Entries keyed by caller id. */
  readonly #entries = new Map<number, StoredEntry<T>>();

  /** Open-addressed cell table: flat keys + parallel bucket arrays. */
  #tableMask: number;
  #tableKeys: Float64Array;
  #tableBuckets: Array<StoredEntry<T>[] | undefined>;
  #usedSlots: number[] = [];

  /** Pooled entry records retained across `clear()` to eliminate per-frame churn. */
  readonly #entryPool: StoredEntry<T>[] = [];
  #poolCursor = 0;

  /** Reusable match scratch for queries; emptied before and after each use. */
  readonly #matches: StoredEntry<T>[] = [];

  /** Next insertion-order ticket. */
  #nextOrder = 0;

  constructor(options: SpatialHashOptions) {
    assertCellSize(options.cellSize);
    this.cellSize = options.cellSize;
    const hint = options.capacityHint ?? 0;
    let cap = 256;
    const target = Math.max(256, hint * 2);
    while (cap < target) cap <<= 1;
    this.#tableMask = cap - 1;
    this.#tableKeys = new Float64Array(cap).fill(EMPTY_KEY);
    this.#tableBuckets = new Array<StoredEntry<T>[] | undefined>(cap);
  }

  /** Number of entries currently stored. */
  get size(): number {
    return this.#entries.size;
  }

  /** Remove every entry and bucket while retaining allocated bucket arrays. */
  clear(): void {
    this.#entries.clear();
    const keys = this.#tableKeys;
    const buckets = this.#tableBuckets;
    const used = this.#usedSlots;
    for (let i = 0; i < used.length; i += 1) {
      const slot = used[i];
      keys[slot] = EMPTY_KEY;
      const b = buckets[slot];
      if (b !== undefined) b.length = 0;
    }
    used.length = 0;
    this.#poolCursor = 0;
    this.#nextOrder = 0;
  }

  /**
   * Insert or replace an entry.
   *
   * A fresh key receives the next insertion-order ticket. Replacing an existing
   * key keeps the original ticket so steering order stays stable when positions
   * are updated in place via {@link SpatialHash.update}.
   */
  insert(key: number, x: number, y: number, z: number, data: T): void {
    const cs = this.cellSize;
    const ix = cellIndex(x, cs);
    const iy = cellIndex(y, cs);
    const iz = cellIndex(z, cs);
    const existing = this.#entries.get(key);
    if (existing !== undefined) {
      const sameCell =
        existing.ix === ix && existing.iy === iy && existing.iz === iz;
      if (!sameCell) {
        this.#removeFromBucket(existing);
        existing.ix = ix;
        existing.iy = iy;
        existing.iz = iz;
        existing.bucketKey = cellKey(ix, iy, iz);
        this.#addToBucket(existing);
      }
      existing.x = x;
      existing.y = y;
      existing.z = z;
      existing.data = data;
      return;
    }

    const bk = cellKey(ix, iy, iz);
    let entry: StoredEntry<T>;
    if (this.#poolCursor < this.#entryPool.length) {
      entry = this.#entryPool[this.#poolCursor++];
      entry.key = key;
      entry.x = x;
      entry.y = y;
      entry.z = z;
      entry.data = data;
      entry.order = this.#nextOrder;
      entry.ix = ix;
      entry.iy = iy;
      entry.iz = iz;
      entry.bucketKey = bk;
    } else {
      entry = {
        key,
        x,
        y,
        z,
        data,
        order: this.#nextOrder,
        ix,
        iy,
        iz,
        bucketKey: bk,
      };
      this.#entryPool.push(entry);
      this.#poolCursor += 1;
    }
    this.#nextOrder += 1;
    this.#entries.set(key, entry);
    this.#addToBucket(entry);
  }

  /** Move an existing entry to a new position. Throws if the key is absent. */
  update(key: number, x: number, y: number, z: number): void {
    const entry = this.#entries.get(key);
    if (entry === undefined) {
      throw new RangeError(`SpatialHash.update: unknown key ${key}`);
    }
    if (entry.x === x && entry.y === y && entry.z === z) {
      return;
    }
    // Same cell (compared by index, not by wrapped key): the bucket membership
    // is unchanged, so skip the remove + add.
    const cs = this.cellSize;
    const ix = cellIndex(x, cs);
    const iy = cellIndex(y, cs);
    const iz = cellIndex(z, cs);
    const sameCell = entry.ix === ix && entry.iy === iy && entry.iz === iz;
    if (!sameCell) {
      this.#removeFromBucket(entry);
      entry.ix = ix;
      entry.iy = iy;
      entry.iz = iz;
      entry.bucketKey = cellKey(ix, iy, iz);
    }
    entry.x = x;
    entry.y = y;
    entry.z = z;
    if (!sameCell) {
      this.#addToBucket(entry);
    }
  }

  /** Remove an entry. Returns `false` when the key was not present. */
  remove(key: number): boolean {
    const entry = this.#entries.get(key);
    if (entry === undefined) {
      return false;
    }
    this.#removeFromBucket(entry);
    this.#entries.delete(key);
    return true;
  }

  /** Whether `key` is currently stored. */
  has(key: number): boolean {
    return this.#entries.has(key);
  }

  /** Lookup by key, or `undefined` when absent. */
  get(key: number): SpatialHashEntry<T> | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) {
      return undefined;
    }
    return {
      key: entry.key,
      x: entry.x,
      y: entry.y,
      z: entry.z,
      data: entry.data,
    };
  }

  /**
   * Collect payloads of every entry within `radius` of `(cx, cy, cz)`.
   *
   * `out` is cleared, then filled in insertion order. Pass `excludeKey` to omit
   * self-neighbours (typical when the query centre is an agent's own position).
   * Returns `out` for chaining. Not reentrant: it shares one internal scratch
   * array, so it must not be called from within another query (no callbacks).
   */
  query(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    out: T[],
    excludeKey?: number,
  ): readonly T[] {
    out.length = 0;
    if (radius < 0 || this.#entries.size === 0) {
      return out;
    }

    const matches = this.#collect(cx, cy, cz, radius, excludeKey);
    for (let i = 0; i < matches.length; i += 1) {
      out.push(matches[i].data);
    }
    matches.length = 0;
    return out;
  }

  /**
   * Collect keys of every entry within `radius` of `(cx, cy, cz)`.
   *
   * Same ordering rules as {@link SpatialHash.query}. Useful when payloads are
   * looked up elsewhere (for example a parallel SoA particle pool).
   */
  queryKeys(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    out: number[],
    excludeKey?: number,
  ): readonly number[] {
    out.length = 0;
    if (radius < 0 || this.#entries.size === 0) {
      return out;
    }

    const matches = this.#collect(cx, cy, cz, radius, excludeKey);
    for (let i = 0; i < matches.length; i += 1) {
      out.push(matches[i].key);
    }
    matches.length = 0;
    return out;
  }

  /**
   * Fills the match scratch with every entry within `radius` of the centre, in
   * insertion order, and returns it.
   *
   * The cell walk costs `(2 * cellRadius + 1)^3` bucket lookups whatever the
   * grid holds. When that is more than the entry count, or is not finite (an
   * infinite radius or centre never ends the walk), every entry is tested
   * instead. Both paths apply the same distance test, so they agree.
   */
  #collect(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    excludeKey: number | undefined,
  ): StoredEntry<T>[] {
    const radiusSq = radius * radius;
    const cellSize = this.cellSize;
    const centerIx = cellIndex(cx, cellSize);
    const centerIy = cellIndex(cy, cellSize);
    const centerIz = cellIndex(cz, cellSize);
    const cellRadius = radius === 0 ? 0 : Math.ceil(radius / cellSize);
    const span = 2 * cellRadius + 1;

    const matches = this.#matches;
    matches.length = 0;
    if (
      !Number.isFinite(centerIx + centerIy + centerIz) ||
      !(span * span * span <= this.#entries.size)
    ) {
      for (const entry of this.#entries.values()) {
        if (entry.key === excludeKey) {
          continue;
        }
        const dx = entry.x - cx;
        const dy = entry.y - cy;
        const dz = entry.z - cz;
        if (dx * dx + dy * dy + dz * dz <= radiusSq) {
          matches.push(entry);
        }
      }
      return sortMatches(matches);
    }
    const tableKeys = this.#tableKeys;
    const tableBuckets = this.#tableBuckets;
    const mask = this.#tableMask;
    for (let iz = centerIz - cellRadius; iz <= centerIz + cellRadius; iz += 1) {
      const zBits = iz & CELL_MASK;
      const hz = Math.imul(zBits, 83492791);
      for (
        let iy = centerIy - cellRadius;
        iy <= centerIy + cellRadius;
        iy += 1
      ) {
        const yBits = iy & CELL_MASK;
        const hyz = Math.imul(yBits, 19349663) ^ hz;
        const yzKey = yBits * CELL_SPAN + zBits;
        for (
          let ix = centerIx - cellRadius;
          ix <= centerIx + cellRadius;
          ix += 1
        ) {
          const xBits = ix & CELL_MASK;
          const ck = xBits * (CELL_SPAN * CELL_SPAN) + yzKey;
          let h = (Math.imul(xBits, 73856093) ^ hyz) | 0;
          h ^= h >>> 16;
          let slot = h & mask;
          let k = tableKeys[slot];
          while (k !== ck && k !== EMPTY_KEY) {
            slot = (slot + 1) & mask;
            k = tableKeys[slot];
          }
          if (k === EMPTY_KEY) {
            continue;
          }
          const bucket = tableBuckets[slot]!;
          const bLen = bucket.length;
          for (let i = 0; i < bLen; i += 1) {
            const entry = bucket[i];
            if (entry.key === excludeKey) {
              continue;
            }
            const dx = entry.x - cx;
            const dy = entry.y - cy;
            const dz = entry.z - cz;
            if (dx * dx + dy * dy + dz * dz <= radiusSq) {
              matches.push(entry);
            }
          }
        }
      }
    }

    return sortMatches(matches);
  }

  #growTable(): void {
    const oldKeys = this.#tableKeys;
    const oldBuckets = this.#tableBuckets;
    const oldUsed = this.#usedSlots;
    const newCap = (this.#tableMask + 1) << 1;
    const newMask = newCap - 1;
    const newKeys = new Float64Array(newCap).fill(EMPTY_KEY);
    const newBuckets = new Array<StoredEntry<T>[] | undefined>(newCap);
    const newUsed: number[] = [];
    for (let i = 0; i < oldUsed.length; i += 1) {
      const oldSlot = oldUsed[i];
      const bucket = oldBuckets[oldSlot];
      if (bucket === undefined || bucket.length === 0) continue;
      const ck = oldKeys[oldSlot];
      const e0 = bucket[0];
      let slot =
        hashCellKey(e0.ix & CELL_MASK, e0.iy & CELL_MASK, e0.iz & CELL_MASK) &
        newMask;
      while (newKeys[slot] !== EMPTY_KEY) {
        slot = (slot + 1) & newMask;
      }
      newKeys[slot] = ck;
      newBuckets[slot] = bucket;
      newUsed.push(slot);
    }
    this.#tableMask = newMask;
    this.#tableKeys = newKeys;
    this.#tableBuckets = newBuckets;
    this.#usedSlots = newUsed;
  }

  #addToBucket(entry: StoredEntry<T>): void {
    if (this.#usedSlots.length * 2 >= this.#tableMask + 1) {
      this.#growTable();
    }
    const ck = entry.bucketKey;
    const mask = this.#tableMask;
    const keys = this.#tableKeys;
    const buckets = this.#tableBuckets;
    let slot =
      hashCellKey(
        entry.ix & CELL_MASK,
        entry.iy & CELL_MASK,
        entry.iz & CELL_MASK,
      ) & mask;
    let k = keys[slot];
    while (k !== ck && k !== EMPTY_KEY) {
      slot = (slot + 1) & mask;
      k = keys[slot];
    }
    if (k === EMPTY_KEY) {
      keys[slot] = ck;
      this.#usedSlots.push(slot);
      let bucket = buckets[slot];
      if (bucket === undefined) {
        bucket = [];
        buckets[slot] = bucket;
      }
      bucket.push(entry);
    } else {
      buckets[slot]!.push(entry);
    }
  }

  #removeFromBucket(entry: StoredEntry<T>): void {
    const ck = entry.bucketKey;
    const mask = this.#tableMask;
    const keys = this.#tableKeys;
    let slot =
      hashCellKey(
        entry.ix & CELL_MASK,
        entry.iy & CELL_MASK,
        entry.iz & CELL_MASK,
      ) & mask;
    let k = keys[slot];
    while (k !== ck && k !== EMPTY_KEY) {
      slot = (slot + 1) & mask;
      k = keys[slot];
    }
    if (k === EMPTY_KEY) {
      return;
    }
    const bucket = this.#tableBuckets[slot]!;
    const index = bucket.indexOf(entry);
    if (index === -1) {
      return;
    }
    const last = bucket.length - 1;
    if (index !== last) {
      bucket[index] = bucket[last];
    }
    bucket.length = last;
  }
}
