import { expect } from "vitest";

// Matrices expose typed arrays, while r187 uses plain arrays. Preserve empty
// bounds (infinities) and nonnumeric Euler order entries in both cases.
export function components(actual, reference, digits = 10) {
  const left = actual.elements ?? actual.toArray?.() ?? actual;
  const right = reference.elements ?? reference.toArray?.() ?? reference;
  expect(left.length).toBe(right.length);
  for (let i = 0; i < right.length; ++i) {
    if (Number.isFinite(right[i]))
      expect(left[i]).toBeCloseTo(right[i], digits);
    else expect(left[i]).toBe(right[i]);
  }
}

/** Packed vertex values read through the attribute interface. */
export function attribute(array, itemSize) {
  return {
    array,
    itemSize,
    normalized: false,
    count: array.length / itemSize,
    getX: (i) => array[i * itemSize],
    getY: (i) => array[i * itemSize + 1],
    getZ: (i) => array[i * itemSize + 2],
    getW: (i) => array[i * itemSize + 3],
  };
}
