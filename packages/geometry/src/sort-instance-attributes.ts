import {
  remapVertexStream,
  type VertexArray,
} from "./interleave-attributes.js";

/** Sort instance tuples by original index without modifying the source. The returned order maps each new index to its original instance. */
export function sortInstanceAttributes<T extends VertexArray>(
  source: {
    readonly count: number;
    readonly attributes: ReadonlyMap<string, T>;
  },
  compare: (left: number, right: number) => number,
): { count: number; attributes: Map<string, T>; order: Uint32Array } {
  const { count, attributes } = source;
  if (!Number.isSafeInteger(count) || count < 0 || count > 0xffffffff)
    throw new RangeError("Invalid instance count.");
  for (const array of attributes.values()) {
    const width = count === 0 ? 0 : array.length / count;
    if (
      count === 0
        ? array.length !== 0
        : !Number.isInteger(width) || width < 1 || width > 16
    )
      throw new RangeError("Instance attribute tuples do not match the count.");
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort(compare);
  const sorted = new Map<string, T>();
  for (const [key, array] of attributes) {
    // remapVertexStream retains the scalar constructor and copies whole records byte-for-byte.
    const copy =
      count === 0
        ? array.slice()
        : remapVertexStream({ array, width: array.length / count }, order)
            .array;
    sorted.set(key, copy as T);
  }
  return { count, order, attributes: sorted };
}
