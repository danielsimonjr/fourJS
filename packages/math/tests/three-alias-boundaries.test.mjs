import { expect, it } from "vitest";
import * as T from "three";
import * as F from "../src/index.js";

it.each([
  ["Vector2", F.Vector2, T.Vector2],
  ["Vector3", F.Vector3, T.Vector3],
  ["Vector4", F.Vector4, T.Vector4],
])(
  "preserves both input choices for in-place %s interpolation",
  (_name, Native, Reference) => {
    const a = [2, -4, 8, 16],
      b = [-1, 3, -7, 9];
    for (const t of [-0.25, 0, 0.5, 1, 1.25]) {
      const target = new Reference().lerpVectors(
        new Reference(...a),
        new Reference(...b),
        t,
      );
      for (const left of [true, false]) {
        const x = new Native(...a),
          y = new Native(...b);
        const out = left ? x : y;
        expect(out.lerpVectors(x, y, t)).toBe(out);
        expect(out.toArray()).toEqual(target.toArray());
        expect((left ? y : x).toArray()).toEqual(
          (left ? b : a).slice(0, target.toArray().length),
        );
      }
    }
  },
);

it.each([
  ["Matrix3", F.Matrix3, T.Matrix3],
  ["Matrix4", F.Matrix4, T.Matrix4],
])(
  "supports %s products aliased on the left, right or both sides",
  (_name, Native, Reference) => {
    const a = [1, -3, 5, 8, 2, 4, 7, 6, -9, 1, 2, 0, 3, -4, 1, 2];
    const b = [2, 4, 3, -6, 1, 7, 0, 8, 5, 9, 1, 6, -2, 0, 5, 7];
    for (const alias of ["left", "right", "both"]) {
      const x = new Native().fromArray(a);
      const y = alias === "both" ? x : new Native().fromArray(b);
      const ref = new Reference().multiplyMatrices(
        new Reference().fromArray(a),
        new Reference().fromArray(alias === "both" ? a : b),
      );
      const target = alias === "right" ? y : x;
      expect(target.multiplyMatrices(x, y)).toBe(target);
      expect(Array.from(target.elements)).toEqual(ref.elements);
    }
  },
);

it("compares transfer values on both sides of the sRGB branch points", () => {
  const decode = (c) => new T.Color(c, c, c).convertSRGBToLinear().r;
  const encode = (c) => new T.Color(c, c, c).convertLinearToSRGB().r;
  for (const offset of [-1e-9, 0, 1e-9]) {
    const encoded = 0.04045 + offset,
      linear = 0.0031308 + offset;
    expect(Math.abs(F.srgbToLinear(encoded) - decode(encoded))).toBeLessThan(
      3e-9,
    );
    expect(Math.abs(F.linearToSrgb(linear) - encode(linear))).toBeLessThan(
      4e-6,
    );
  }
  expect(F.srgbToLinear(0.04045)).toBe(0.04045 / 12.92);
  expect(F.linearToSrgb(0.0031308)).toBe(0.0031308 * 12.92);
  expect(F.srgbToLinear(-0.5)).toBe(-F.srgbToLinear(0.5));
  expect(decode(-0.5)).toBe(-0.5 * 0.0773993808);
});

it("includes exact face, corner and sphere tangency and excludes one representable step beyond", () => {
  function query(lib, delta) {
    const v = (x, y, z) => new lib.Vector3(x, y, z);
    const box = new lib.Box3(v(-1, -1, -1), v(1, 1, 1));
    return [
      box.containsPoint(v(1 + delta, 0, 0)),
      box.intersectsBox(new lib.Box3(v(1 + delta, 1, 1), v(2, 2, 2))),
      box.intersectsSphere(new lib.Sphere(v(2 + 2 * delta, 0, 0), 1)),
    ];
  }
  for (const d of [0, Number.EPSILON]) {
    expect(query(F, d)).toEqual(query(T, d));
    expect(query(F, d)).toEqual(Array(3).fill(d === 0));
  }
});
