import { expect } from "vitest";

/**
 * Asserts that sRGB transfer results match the recorded reference within a relative tolerance.
 *
 * @param {readonly number[]} actual
 * @param {unknown} expected
 */
export function expectSRGBClose(actual, expected) {
  expect(Array.isArray(actual)).toBe(true);
  expect(Array.isArray(expected)).toBe(true);
  const reference = /** @type {readonly unknown[]} */ (expected);
  expect(actual).toHaveLength(reference.length);
  actual.forEach((value, index) => {
    const other = reference[index];
    expect(typeof value).toBe("number");
    expect(typeof other).toBe("number");
    const b = /** @type {number} */ (other);
    expect(Number.isFinite(value)).toBe(true);
    expect(Number.isFinite(b)).toBe(true);
    if (value === 0 && b === 0) expect(value).toBe(b);
    // These values come from Math.pow in the sRGB transfer function, whose last bits can differ by engine or platform, so the bound is relative.
    const tolerance = Math.max(
      4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(b)),
      1e-300,
    );
    expect(
      Math.abs(value - b) <= tolerance,
      "component " +
        index +
        ": " +
        value +
        " differs from " +
        b +
        " by more than " +
        tolerance,
    ).toBe(true);
  });
}
