import { expect, expectTypeOf, it } from "vitest";
import { Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves vector subclasses and component values like r187", () => {
  const r187 = recording.inOrder("preserves vector subclasses and component");

  class Point extends Vector2 {
    readonly kind = "point";
  }
  class Direction extends Vector3 {
    readonly kind = "direction";
  }
  class Plane extends Vector4 {
    readonly kind = "plane";
  }
  const point = new Point(-3, 6);
  const direction = new Direction(-3, 6, 5);
  const plane = new Plane(-3, 6, 5, -4);
  expectTypeOf(point.clone()).toEqualTypeOf<Point>();
  expectTypeOf(direction.clone()).toEqualTypeOf<Direction>();
  expectTypeOf(plane.clone()).toEqualTypeOf<Plane>();
  for (const source of [point, direction, plane] as const) {
    source.onChanged = () => {};
    const clone = source.clone();
    expect(clone.constructor).toBe(source.constructor);
    source.setScalar(0);
    expect(clone.toArray()).toEqual(r187("expected"));
    expect(clone.onChanged).toBeUndefined();
  }
});

it("retains the Matrix3 subclass with independent storage like r187", () => {
  const r187 = recording.inOrder("retains the Matrix3 subclass");

  class Basis extends Matrix3 {
    readonly kind = "basis";
  }
  const values = [1, 2, -3, 4, 5, 6, 7, -8, 9];
  const source = new Basis().fromArray(values);
  source.onChanged = () => {};
  const clone = source.clone();
  expectTypeOf(clone).toEqualTypeOf<Basis>();
  source.identity();
  expect(clone).toBeInstanceOf(Basis);
  expect(clone.toArray()).toEqual(r187("expected"));
  expect(clone.onChanged).toBeUndefined();
});

it("keeps Matrix4 clones as base matrices like r187", () => {
  class Transform extends Matrix4 {}
  expect(new Transform().clone().constructor).toBe(Matrix4);
});
