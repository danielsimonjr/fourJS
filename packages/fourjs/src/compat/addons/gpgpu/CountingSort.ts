import { BufferAttribute } from "../../attributes.js";

/** Configuration for {@link CountingSort}. */
export interface CountingSortOptions {
  /** Number of bins. Default `4096`. */
  readonly binCount?: number;
  /** Stored for r187 compatibility; the CPU sort does not use it. Default `256`. */
  readonly workgroupSize?: number;
}

/** Maps an element index to an integer bin in `[0, binCount)`. */
export type CountingSortBinFunction = (index: number) => number;

function requireCount(name: string, value: number, minimum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(
      `CountingSort: ${name} must be an integer of at least ${minimum}.`,
    );
  }
  return value;
}

function unsupported(member: string): never {
  throw new Error(
    `CountingSort.${member} is not supported in fourJS yet. Use computeCPU() and orderAttribute.`,
  );
}

/**
 * Stable counting sort of element indices by bin, with the r187 CPU contract.
 *
 * {@link CountingSort.computeCPU} writes the sorted order to
 * {@link CountingSort.orderAttribute}. The members that need TSL storage
 * buffers or a compute pass throw.
 */
export class CountingSort {
  /** Number of elements to sort. */
  readonly count: number;
  /** Number of bins. */
  readonly binCount: number;
  /** Requested compute workgroup size. */
  readonly workgroupSize: number;
  /** Sorted order: a permutation of `[0, count)`, initially the identity. */
  readonly orderAttribute: BufferAttribute<Uint32Array>;
  readonly #bins: Uint32Array;
  readonly #offsets: Uint32Array;
  #resolvingBins = false;

  constructor(
    count: number,
    { binCount = 4096, workgroupSize = 256 }: CountingSortOptions = {},
  ) {
    this.count = requireCount("count", count, 0);
    this.binCount = requireCount("binCount", binCount, 1);
    this.workgroupSize = requireCount("workgroupSize", workgroupSize, 1);
    this.orderAttribute = new BufferAttribute(
      Uint32Array.from({ length: count }, (_, index) => index),
      1,
    );
    this.#bins = new Uint32Array(count);
    this.#offsets = new Uint32Array(binCount);
  }

  /** Unsupported TSL storage node of the sorted order. Throws. */
  get orderRead(): never {
    return unsupported("orderRead");
  }

  /**
   * Sorts on the CPU and marks {@link CountingSort.orderAttribute} for upload.
   * An invalid bin throws a `RangeError` and keeps the previous order.
   * A nested call on the same sorter throws before changing the order.
   */
  computeCPU(binFn: CountingSortBinFunction): void {
    if (this.#resolvingBins) {
      throw new Error("CountingSort: computeCPU is already computing bins.");
    }
    const { binCount, count } = this;
    const bins = this.#bins;
    const offsets = this.#offsets.fill(0);
    this.#resolvingBins = true;
    try {
      for (let index = 0; index < count; index++) {
        const bin = binFn(index);
        if (!Number.isInteger(bin) || bin < 0 || bin >= binCount) {
          throw new RangeError(
            `CountingSort: bin ${bin} of element ${index} is not an integer in [0, ${binCount}).`,
          );
        }
        bins[index] = bin;
        offsets[bin]++;
      }
    } finally {
      this.#resolvingBins = false;
    }
    let start = 0;
    for (let bin = 0; bin < binCount; bin++) {
      const size = offsets[bin];
      offsets[bin] = start;
      start += size;
    }
    const order = this.orderAttribute.array;
    for (let index = 0; index < count; index++) {
      order[offsets[bins[index]]++] = index;
    }
    this.orderAttribute.needsUpdate = true;
  }

  /** Unsupported TSL bin expression. Throws. */
  setBinNode(_binNode: unknown): never {
    return unsupported("setBinNode()");
  }

  /** Unsupported GPU sort. Throws. */
  compute(_renderer: unknown): never {
    return unsupported("compute()");
  }

  /** Unsupported WebGL storage buffer path. Throws. */
  enableWebGLBuffers(): never {
    return unsupported("enableWebGLBuffers()");
  }
}
