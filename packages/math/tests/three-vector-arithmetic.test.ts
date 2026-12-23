import { describe, expect, it } from "vitest";

import {
  SphericalHarmonics3,
  Vector2,
  Vector3,
  Vector4,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

describe("Three.js r187 vector arithmetic", () => {
  for (const Vector of [Vector2, Vector3, Vector4] as const) {
    it(`matches scalar arithmetic for ${Vector.name}`, () => {
      const r187 = recording.inOrder(
        `matches scalar arithmetic for ${Vector.name}`,
      );

      for (const divisor of [3, 0, -0, Infinity]) {
        const actual = new Vector(6, -3, 0, 9);
        let notifications = 0;
        actual.onChanged = () => notifications++;
        expect(actual.multiplyScalar(-2).divideScalar(divisor)).toBe(actual);
        const expected = r187("expected");
        for (const [i, value] of expected.entries()) {
          const key = (["x", "y", "z", "w"] as const)[i];
          expect(Reflect.get(actual, key)).toBe(value);
        }
        expect(notifications).toBe(2);
      }
    });
  }

  it("supports aliased scaled addition and squared distances in 2D and 3D", () => {
    const a = new Vector2(2, -3);
    a.addScaledVector(a, -4);
    expect([a.x, a.y]).toEqual([-6, 9]);
    expect(a.distanceToSquared(new Vector2(1, 2))).toBe(98);

    const c = new Vector3(2, -3, 5);
    c.addScaledVector(c, -4);
    expect([c.x, c.y, c.z]).toEqual([-6, 9, -15]);
    expect(c.distanceToSquared(new Vector3(1, 2, 3))).toBe(422);
  });
});

it("evaluates three-band RGB radiance and hemisphere irradiance against r187", () => {
  const r187 = recording.inOrder("evaluates three-band RGB radiance");

  const values = Array.from({ length: 27 }, (_, i) => Math.sin(i * 1.8) * 2);
  const field = new SphericalHarmonics3().fromArray(values);
  const out = new Vector3();
  for (let i = 0; i < 128; i++) {
    const direction = new Vector3(
      Math.sin(i * 3),
      Math.cos(i * 5),
      Math.sin(0.5 + i * 7),
    ).normalize();
    const bases: number[] = [];
    SphericalHarmonics3.getBasisAt(direction, bases);
    for (let k = 0; k < 9; k++)
      expect(bases[k]).toBeCloseTo(r187("expected"), 12);
    for (const method of ["getAt", "getIrradianceAt"] as const) {
      const actual = field[method](direction, out);
      const other = r187("other");
      for (const k of ["x", "y", "z"] as const)
        expect(actual[k]).toBeCloseTo(other[k], 4);
    }
  }
  const constant = new SphericalHarmonics3();
  constant.coefficients[0].set(1, 2, 3).scale(1 / 0.282095);
  expect(constant.getIrradianceAt(new Vector3(0, 1, 0), out).z).toBeCloseTo(
    3 * Math.PI,
    10,
  );
});
it("blends, copies and packs independent SH coefficients", () => {
  const values = Float32Array.from({ length: 28 }, (_, i) => i);
  const src = new SphericalHarmonics3().fromArray(values, 1);
  const copy = src.clone();
  expect(copy.equals(src)).toBe(true);
  copy.zero().addScaledSH(src, 0.25).add(src).scale(2).lerp(src, 0.5);
  expect(copy.coefficients[0].x).toBeCloseTo(1.75);
  expect(src.coefficients[0].x).toBe(1);
  const out = new Float32Array(30);
  expect(src.toArray(out, 2)).toBe(out);
  expect(out.slice(2, 29)).toEqual(values.slice(1));
  expect(() => src.set([])).toThrow();
  expect(() => src.toArray(out, 4)).toThrow();
  expect(() => src.fromArray([])).toThrow();
});
