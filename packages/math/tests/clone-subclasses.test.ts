import * as three from "three";
import { expect, expectTypeOf, it } from "vitest";
import { Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "../src/index.js";

it("preserves vector subclasses and component values like r187", () => {
  class Point extends Vector2 {
    readonly kind = "point";
  }
  class Direction extends Vector3 {
    readonly kind = "direction";
  }
  class Plane extends Vector4 {
    readonly kind = "plane";
  }
  class RefPoint extends three.Vector2 {}
  class RefDirection extends three.Vector3 {}
  class RefPlane extends three.Vector4 {}
  const point = new Point(-3, 6);
  const direction = new Direction(-3, 6, 5);
  const plane = new Plane(-3, 6, 5, -4);
  expectTypeOf(point.clone()).toEqualTypeOf<Point>();
  expectTypeOf(direction.clone()).toEqualTypeOf<Direction>();
  expectTypeOf(plane.clone()).toEqualTypeOf<Plane>();
  for (const [source, reference] of [
    [point, new RefPoint(-3, 6)],
    [direction, new RefDirection(-3, 6, 5)],
    [plane, new RefPlane(-3, 6, 5, -4)],
  ] as const) {
    source.onChanged = () => {};
    const clone = source.clone();
    const expected = reference.clone();
    expect(expected.constructor).toBe(reference.constructor);
    expect(clone.constructor).toBe(source.constructor);
    source.setScalar(0);
    expect(clone.toArray()).toEqual(expected.toArray());
    expect(clone.onChanged).toBeUndefined();
  }
});

it("retains the Matrix3 subclass with independent storage like r187", () => {
  class Basis extends Matrix3 {
    readonly kind = "basis";
  }
  class RefBasis extends three.Matrix3 {}
  const values = [1, 2, -3, 4, 5, 6, 7, -8, 9];
  const source = new Basis().fromArray(values);
  source.onChanged = () => {};
  const clone = source.clone();
  expectTypeOf(clone).toEqualTypeOf<Basis>();
  const expected = new RefBasis().fromArray(values).clone();
  source.identity();
  expect(expected).toBeInstanceOf(RefBasis);
  expect(clone).toBeInstanceOf(Basis);
  expect(clone.toArray()).toEqual(expected.toArray());
  expect(clone.onChanged).toBeUndefined();
});

it("keeps Matrix4 clones as base matrices like r187", () => {
  class Transform extends Matrix4 {}
  class RefTransform extends three.Matrix4 {}
  expect(new RefTransform().clone().constructor).toBe(three.Matrix4);
  expect(new Transform().clone().constructor).toBe(Matrix4);
});
