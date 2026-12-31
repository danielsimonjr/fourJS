import { radixSort } from "@fourjs/core";

/** Configuration for {@link CountingSort}. */
export interface CountingSortOptions {
  readonly count?: number;
  readonly binCount?: number;
  readonly descending?: boolean;
}

/** Callback mapping an input item value and index to a non-negative integer bin. */
export type BinExtractor = (value: number, index: number) => number;

/**
 * Stable linear-time counting and radix index sorter backed by native
 * `@fourjs/core` {@link radixSort}.
 */
export class CountingSort {
  count: number;
  binCount: number;
  descending: boolean;
  #binNode: BinExtractor | null = null;
  #webglBuffersEnabled = false;

  constructor(options: CountingSortOptions = {}) {
    this.count = options.count ?? 0;
    this.binCount = options.binCount ?? 256;
    this.descending = options.descending ?? false;
  }

  /** Whether WebGL-compatible buffer staging is enabled. */
  get webglBuffersEnabled(): boolean {
    return this.#webglBuffersEnabled;
  }

  /** Configures a custom bin mapping function applied to each key before sorting. */
  setBinNode(binFn: BinExtractor | null): this {
    this.#binNode = binFn;
    return this;
  }

  /** Toggles WebGL buffer compatibility mode for downstream consumers. */
  enableWebGLBuffers(enabled = true): this {
    this.#webglBuffersEnabled = Boolean(enabled);
    return this;
  }

  /**
   * Computes a stable sorted index permutation on CPU using prefix-sum histogram
   * bins (or native `@fourjs/core` radix sort when keys exceed `binCount`).
   */
  computeCPU(keys: ArrayLike<number>, out?: Uint32Array): Uint32Array {
    const n = keys.length;
    const indices = out && out.length >= n ? out : new Uint32Array(n);
    if (n === 0) return indices;
    const bins = new Uint32Array(n);
    let maxBin = 0;
    for (let i = 0; i < n; i++) {
      const raw = this.#binNode ? this.#binNode(keys[i], i) : keys[i];
      const b = raw > 0 ? Math.floor(raw) >>> 0 : 0;
      bins[i] = b;
      if (b > maxBin) maxBin = b;
    }
    if (maxBin < Math.max(1, this.binCount) && maxBin <= 65536) {
      const hist = new Uint32Array(maxBin + 1);
      for (let i = 0; i < n; i++) hist[bins[i]]++;
      let offset = 0;
      if (this.descending) {
        for (let b = maxBin; b >= 0; b--) {
          const c = hist[b];
          hist[b] = offset;
          offset += c;
        }
      } else {
        for (let b = 0; b <= maxBin; b++) {
          const c = hist[b];
          hist[b] = offset;
          offset += c;
        }
      }
      for (let i = 0; i < n; i++) {
        indices[hist[bins[i]]++] = i;
      }
      return indices;
    }
    for (let i = 0; i < n; i++) indices[i] = i;
    radixSort(indices, {
      descending: this.descending,
      key: (idx: number) => bins[idx],
    });
    return indices;
  }

  /** Runs the sort and returns the sorted index permutation. */
  compute(keys: ArrayLike<number>, out?: Uint32Array): Uint32Array {
    return this.computeCPU(keys, out);
  }
}
