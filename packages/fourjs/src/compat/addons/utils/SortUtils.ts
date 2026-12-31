import { radixSort as nativeRadixSort } from "@fourjs/core";

/** Options accepted by Three.js r187 {@link radixSort}. */
export interface ThreeRadixSortOptions<T> {
  /** Extract a 32-bit unsigned integer sort key for element `el`. */
  get: (el: T) => number;
  /** Optional scratch buffer of length >= `arr.length`. */
  aux?: T[];
  /** Sort in descending order when true. */
  reversed?: boolean;
}

/** Deterministic 32-bit LSB radix sort delegating to native `@fourjs/core` `radixSort`. */
export function radixSort<T>(arr: T[], opt: ThreeRadixSortOptions<T>): T[] {
  nativeRadixSort(arr, {
    key: opt.get,
    scratch: opt.aux,
    descending: opt.reversed,
  });
  return arr;
}
