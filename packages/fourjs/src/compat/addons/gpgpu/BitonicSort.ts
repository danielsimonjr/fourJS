/** Numeric buffer supported by bitonic compare-exchange sorting. */
export type SortableKeyBuffer =
  Float32Array | Float64Array | Int32Array | Uint32Array | number[];

/** Optional payload array kept synchronized with key swaps. */
export type SortableValueBuffer =
  Uint32Array | Int32Array | Float32Array | number[];

/** Pair of array indices compared in a single bitonic network step. */
export interface BitonicPair {
  readonly left: number;
  readonly right: number;
}

/** Configuration for {@link BitonicSort}. */
export interface BitonicSortOptions {
  readonly values?: SortableValueBuffer;
  readonly descending?: boolean;
}

/**
 * Computes the partner index pair for a bitonic flip pass of block height `h`.
 * Matches Three.js r187 `getBitonicFlipIndices`.
 */
export function getBitonicFlipIndices(index: number, h: number): BitonicPair {
  const half = h >>> 1;
  const q = Math.floor((2 * index) / h) * h;
  const offset = index % half;
  return { left: q + offset, right: q + h - 1 - offset };
}

/**
 * Computes the partner index pair for a bitonic disperse pass of block height `h`.
 * Matches Three.js r187 `getBitonicDisperseIndices`.
 */
export function getBitonicDisperseIndices(
  index: number,
  h: number,
): BitonicPair {
  const half = h >>> 1;
  const q = Math.floor((2 * index) / h) * h;
  const left = q + (index % half);
  return { left, right: left + half };
}

interface BitonicPass {
  readonly kind: "flip" | "disperse";
  readonly height: number;
}

/**
 * Parallel-network bitonic sorter that executes exact flip and disperse stages
 * over numeric keys and an optional synchronized payload buffer.
 */
export class BitonicSort {
  readonly keys: SortableKeyBuffer;
  readonly values: SortableValueBuffer | null;
  readonly descending: boolean;
  readonly paddedLength: number;
  readonly #passes: readonly BitonicPass[];
  #nextPass = 0;

  constructor(keys: SortableKeyBuffer, options: BitonicSortOptions = {}) {
    this.keys = keys;
    this.values = options.values ?? null;
    this.descending = options.descending ?? false;
    let padded = 1;
    while (padded < keys.length) padded <<= 1;
    this.paddedLength = padded;
    const passes: BitonicPass[] = [];
    for (let h = 2; h <= padded; h <<= 1) {
      passes.push({ kind: "flip", height: h });
      for (let hh = h >>> 1; hh >= 2; hh >>>= 1) {
        passes.push({ kind: "disperse", height: hh });
      }
    }
    this.#passes = passes;
  }

  /** Total number of bitonic flip/disperse passes required for this buffer length. */
  get stepCount(): number {
    return this.#passes.length;
  }

  /** Executes a single bitonic pass (`stepIndex`, or the next sequential pass). */
  computeStep(stepIndex = this.#nextPass): boolean {
    if (stepIndex < 0 || stepIndex >= this.#passes.length) return false;
    const pass = this.#passes[stepIndex];
    const halfCount = this.paddedLength >>> 1;
    const n = this.keys.length;
    const sentinel = this.descending ? -Infinity : Infinity;
    for (let i = 0; i < halfCount; i++) {
      const pair =
        pass.kind === "flip"
          ? getBitonicFlipIndices(i, pass.height)
          : getBitonicDisperseIndices(i, pass.height);
      const leftVal = pair.left < n ? this.keys[pair.left] : sentinel;
      const rightVal = pair.right < n ? this.keys[pair.right] : sentinel;
      const shouldSwap = this.descending
        ? leftVal < rightVal
        : leftVal > rightVal;
      if (shouldSwap && pair.left < n && pair.right < n) {
        this.keys[pair.left] = rightVal;
        this.keys[pair.right] = leftVal;
        if (this.values) {
          const tmp = this.values[pair.left];
          this.values[pair.left] = this.values[pair.right];
          this.values[pair.right] = tmp;
        }
      }
    }
    this.#nextPass = stepIndex + 1;
    return true;
  }

  /** Runs all remaining bitonic passes to produce a completely sorted buffer. */
  compute(): this {
    for (let step = this.#nextPass; step < this.#passes.length; step++) {
      this.computeStep(step);
    }
    this.#nextPass = 0;
    return this;
  }
}
