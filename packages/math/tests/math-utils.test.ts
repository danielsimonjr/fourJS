import { MathUtils as reference } from "three";
import { calcKoverI } from "three/addons/curves/NURBSUtils.js";
import { getNormalizationScale } from "three/src/math/MathUtils.js";
import { describe, expect, it } from "vitest";

import { MathUtils } from "../src/index.js";

const values = [
  -Infinity,
  -1.5,
  -0,
  0,
  Number.MIN_VALUE,
  0.25,
  1,
  3.5,
  2 ** 40,
  2 ** 40 + 1,
  Number.MAX_VALUE,
  Infinity,
  NaN,
];

describe("MathUtils r187 scalar operations", () => {
  it("matches the r187 NURBS binomial helper and avoids intermediate factorial overflow", () => {
    for (let n = 0; n <= 30; n++)
      for (let k = 0; k <= n; k++)
        expect(MathUtils.binomialCoefficient(n, k)).toBe(
          Math.round(calcKoverI(n, k)),
        );
    expect(MathUtils.binomialCoefficient(200, 198)).toBe(19900);
    expect(MathUtils.binomialCoefficient(2, 3)).toBe(0);
    expect(MathUtils.binomialCoefficient(2000, 1000)).toBe(Infinity);
    for (const [n, k] of [
      [1.5, 1],
      [3, NaN],
      [-1, 0],
      [3, -1],
    ])
      expect(() => MathUtils.binomialCoefficient(n, k)).toThrow(RangeError);
  });
  it("matches angle conversions and power-of-two operations", () => {
    expect(MathUtils.DEG2RAD).toBe(reference.DEG2RAD);
    expect(MathUtils.RAD2DEG).toBe(reference.RAD2DEG);
    for (const value of values) {
      expect(MathUtils.degToRad(value)).toBe(reference.degToRad(value));
      expect(MathUtils.radToDeg(value)).toBe(reference.radToDeg(value));
      expect(MathUtils.isPowerOfTwo(value)).toBe(reference.isPowerOfTwo(value));
      expect(MathUtils.ceilPowerOfTwo(value)).toBe(
        reference.ceilPowerOfTwo(value),
      );
      expect(MathUtils.floorPowerOfTwo(value)).toBe(
        reference.floorPowerOfTwo(value),
      );
    }
  });

  it("matches wrapping and triangle waves at both ends of each period", () => {
    for (const value of values) {
      expect(MathUtils.pingpong(value)).toBe(reference.pingpong(value));
      for (const length of [-2, 0, 0.5, 4]) {
        expect(MathUtils.euclideanModulo(value, length)).toBe(
          reference.euclideanModulo(value, length),
        );
        expect(MathUtils.pingpong(value, length)).toBe(
          reference.pingpong(value, length),
        );
      }
    }
  });

  it("matches interval operations with ascending, descending and equal endpoints", () => {
    for (const [start, end] of [
      [0, 1],
      [-2, 3],
      [3, -2],
      [1, 1],
    ] as const) {
      for (const value of values) {
        expect(MathUtils.clamp(value, start, end)).toBe(
          reference.clamp(value, start, end),
        );
        expect(MathUtils.smoothstep(value, start, end)).toBe(
          reference.smoothstep(value, start, end),
        );
        expect(MathUtils.smootherstep(value, start, end)).toBe(
          reference.smootherstep(value, start, end),
        );
        expect(MathUtils.inverseLerp(start, end, value)).toBe(
          reference.inverseLerp(start, end, value),
        );
        expect(MathUtils.lerp(start, end, value)).toBe(
          reference.lerp(start, end, value),
        );
        expect(MathUtils.mapLinear(value, start, end, 13, -9)).toBe(
          reference.mapLinear(value, start, end, 13, -9),
        );
        expect(MathUtils.damp(start, end, value, 0.25)).toBe(
          reference.damp(start, end, value, 0.25),
        );
      }
    }
  });

  it("encodes and decodes each normalized attribute storage type", () => {
    for (const ArrayType of [
      Float32Array,
      Uint32Array,
      Uint16Array,
      Uint8Array,
      Uint8ClampedArray,
      Int32Array,
      Int16Array,
      Int8Array,
    ]) {
      const array = new ArrayType(0);
      expect(MathUtils.getNormalizationScale(array)).toBe(
        getNormalizationScale(array),
      );
      for (const value of [...values, -128, -32768, -2147483648]) {
        expect(MathUtils.normalize(value, array)).toBe(
          reference.normalize(value, array),
        );
        expect(MathUtils.denormalize(value, array)).toBe(
          reference.denormalize(value, array),
        );
      }
    }
    // These inputs are possible at the JavaScript API boundary.
    const unsupported = new Float64Array(0) as unknown as Float32Array;
    expect(MathUtils.getNormalizationScale(unsupported)).toBeUndefined();
    expect(() => MathUtils.normalize(1, unsupported)).toThrow(
      "Invalid component type",
    );
    expect(() => MathUtils.denormalize(1, unsupported)).toThrow(
      "Invalid component type",
    );
  });
});
