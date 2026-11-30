interface WritableSequence<T> extends ArrayLike<T> {
  [index: number]: T;
}

/** Storage and ordering for a stable unsigned integer sort. */
export interface RadixSortOptions<T> {
  readonly descending?: boolean;
  /** Optional non-overlapping storage with room for every input element. */
  readonly scratch?: WritableSequence<T>;
}

/** Stably sorts numeric values in place by their unsigned 32-bit representation. */
export function radixSort(
  values: WritableSequence<number>,
  options?: RadixSortOptions<number>,
): void;
/** Stably sorts records by an unsigned 32-bit key. */
export function radixSort<T>(
  values: WritableSequence<T>,
  options: RadixSortOptions<T> & { key: (value: T) => number },
): void;
export function radixSort<T>(
  values: WritableSequence<T>,
  options: RadixSortOptions<T> & { key?: (value: T) => number } = {},
): void {
  const n = values.length;
  if (n < 2) return;
  const scratch = options.scratch ?? new Array<T>(n);
  if (
    scratch.length < n ||
    scratch === values ||
    (ArrayBuffer.isView(values) &&
      ArrayBuffer.isView(scratch) &&
      values.buffer === scratch.buffer &&
      values.byteOffset < scratch.byteOffset + scratch.byteLength &&
      scratch.byteOffset < values.byteOffset + values.byteLength)
  )
    throw new RangeError(
      "Radix sort scratch storage must be disjoint and large enough for the input.",
    );
  const key = options.key ?? Number;
  const mask = options.descending ? 255 : 0;
  const offsets = new Uint32Array(256);
  let from = values,
    to = scratch;
  for (let shift = 0; shift < 32; shift += 8) {
    offsets.fill(0);
    for (let i = 0; i < n; i++)
      offsets[((key(from[i]) >>> shift) & 255) ^ mask]++;
    let offset = 0;
    for (let i = 0; i < offsets.length; i++) {
      const count = offsets[i];
      offsets[i] = offset;
      offset += count;
    }
    for (let i = 0; i < n; i++) {
      const value = from[i];
      const bucket = ((key(value) >>> shift) & 255) ^ mask;
      to[offsets[bucket]++] = value;
    }
    const previous = from;
    from = to;
    to = previous;
  }
}
