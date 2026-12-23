import { describe, expect, it } from "vitest";

import { MathUtils } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
    const r187 = recording.inOrder("NURBS binomial helper and avoids");

    for (let n = 0; n <= 30; n++)
      for (let k = 0; k <= n; k++)
        expect(MathUtils.binomialCoefficient(n, k)).toBe(
          Math.round(r187("calcKoverI")),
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
    const r187 = recording.inOrder("angle conversions and power-of-two");

    expect(MathUtils.DEG2RAD).toBe(r187("DEG2RAD"));
    expect(MathUtils.RAD2DEG).toBe(r187("RAD2DEG"));
    for (const value of values) {
      expect(MathUtils.degToRad(value)).toBe(r187("degToRad"));
      expect(MathUtils.radToDeg(value)).toBe(r187("radToDeg"));
      expect(MathUtils.isPowerOfTwo(value)).toBe(r187("isPowerOfTwo"));
      expect(MathUtils.ceilPowerOfTwo(value)).toBe(r187("ceilPowerOfTwo"));
      expect(MathUtils.floorPowerOfTwo(value)).toBe(r187("floorPowerOfTwo"));
    }
  });

  it("matches wrapping and triangle waves at both ends of each period", () => {
    const r187 = recording.inOrder("wrapping and triangle waves at both ends");

    for (const value of values) {
      expect(MathUtils.pingpong(value)).toBe(r187("pingpong"));
      for (const length of [-2, 0, 0.5, 4]) {
        expect(MathUtils.euclideanModulo(value, length)).toBe(
          r187("euclideanModulo"),
        );
        expect(MathUtils.pingpong(value, length)).toBe(
          r187("reference.pingpong"),
        );
      }
    }
  });

  it("matches interval operations with ascending, descending and equal endpoints", () => {
    const r187 = recording.inOrder("interval operations with ascending");

    for (const [start, end] of [
      [0, 1],
      [-2, 3],
      [3, -2],
      [1, 1],
    ] as const) {
      for (const value of values) {
        expect(MathUtils.clamp(value, start, end)).toBe(r187("clamp"));
        expect(MathUtils.smoothstep(value, start, end)).toBe(
          r187("smoothstep"),
        );
        expect(MathUtils.smootherstep(value, start, end)).toBe(
          r187("smootherstep"),
        );
        expect(MathUtils.inverseLerp(start, end, value)).toBe(
          r187("inverseLerp"),
        );
        expect(MathUtils.lerp(start, end, value)).toBe(r187("lerp"));
        expect(MathUtils.mapLinear(value, start, end, 13, -9)).toBe(
          r187("mapLinear"),
        );
        expect(MathUtils.damp(start, end, value, 0.25)).toBe(r187("damp"));
      }
    }
  });

  it("encodes and decodes each normalized attribute storage type", () => {
    const r187 = recording.inOrder("encodes and decodes each normalized");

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
        r187("getNormalizationScale"),
      );
      for (const value of [...values, -128, -32768, -2147483648]) {
        expect(MathUtils.normalize(value, array)).toBe(r187("normalize"));
        expect(MathUtils.denormalize(value, array)).toBe(r187("denormalize"));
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
