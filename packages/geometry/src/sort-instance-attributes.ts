import {
  remapVertexStream,
  type VertexArray,
} from "./interleave-attributes.js";

/** Sort instance tuples by original index without modifying the source. The returned order maps each new index to its original instance. */
export function sortInstanceAttributes<T extends VertexArray>(
  source: {
    readonly count: number;
    /** Total allocated records in each stream, including inactive slots. Defaults to count. */
    readonly capacity?: number;
    readonly attributes: ReadonlyMap<string, T>;
  },
  compare: (left: number, right: number) => number,
): { count: number; attributes: Map<string, T>; order: Uint32Array } {
  const { count, capacity = count, attributes } = source;
  if (!Number.isSafeInteger(count) || count < 0 || count > 0xffffffff)
    throw new RangeError("Invalid instance count.");
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < count ||
    capacity > 0xffffffff
  )
    throw new RangeError("Invalid instance capacity.");
  for (const array of attributes.values()) {
    const width = capacity === 0 ? 0 : array.length / capacity;
    if (
      capacity === 0
        ? array.length !== 0
        : !Number.isInteger(width) || width < 1 || width > 16
    )
      throw new RangeError("Instance attribute tuples do not match the count.");
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort(compare);
  const sorted = new Map<string, T>();
  for (const [key, array] of attributes) {
    // remapVertexStream retains the scalar constructor and copies whole records byte-for-byte.
    const width = capacity ? array.length / capacity : 0;
    const copy = count
      ? remapVertexStream({ array, width }, order).array
      : array.slice(0, 0);
    if (capacity > count) {
      const full = array.slice();
      new Uint8Array(full.buffer).set(
        new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength),
      );
      sorted.set(key, full as T);
      continue;
    }
    sorted.set(key, copy as T);
  }
  return { count, order, attributes: sorted };
}
