import {
  Box3,
  Sphere,
  Triangle,
  Vector2,
  Vector3,
  Vector4,
} from "@fourjs/math";
import { expect, it } from "vitest";
import { BufferAttribute } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches decoded r187 attribute bounds, indexed winding and enclosing spheres", () => {
  const array = new Int8Array([
    -128, 0, 10, 111, 117, -60, 0, 31, 77, 127, -3, -21,
  ]);
  const attr = new BufferAttribute(array, 4, true);
  const r187 = reference("normalized signed bytes");
  expect(attr.getW(2)).toBe(r187.w);
  for (const [row, col] of [
    [-1, 0],
    [3, 0],
    [0.5, 0],
    [0, 4],
    [0, -1],
    [0, 1.5],
  ]) {
    expect(() => attr.getComponent(row, col)).toThrow(RangeError);
  }
  const weights = new Vector3(0.2, 0.3, 0.5);
  for (const target of [new Vector2(), new Vector3(), new Vector4()]) {
    expect(
      Triangle.getInterpolatedAttribute(attr, 2, 0, 1, weights, target),
    ).toBe(target);
    expect(target.toArray()).toEqual(
      r187.interpolated.slice(0, target.toArray().length),
    );
  }
  const box = new Box3().setFromBufferAttribute(attr);
  expect(box.min.toArray()).toEqual(r187.min);
  expect(box.max.toArray()).toEqual(r187.max);
  const sphere = box.getBoundingSphere(new Sphere());
  expect(sphere.center.toArray()).toEqual(r187.center);
  expect(sphere.radius).toBeCloseTo(r187.radius, 14);
  const triangle = new Triangle().setFromAttributeAndIndices(attr, 2, 0, 1);
  for (const k of ["a", "b", "c"] as const)
    expect(triangle[k].toArray()).toEqual(r187[k]);
  triangle.setFromPointsAndIndices(
    [triangle.a, triangle.b, triangle.c],
    1,
    2,
    1,
  );
  expect(triangle.a.toArray()).toEqual(r187.b);
  expect(triangle.b.toArray()).toEqual(r187.c);
  expect(triangle.c.toArray()).toEqual(r187.b);
  box
    .setFromBufferAttribute(new BufferAttribute(new Float32Array(), 3))
    .getBoundingSphere(sphere);
  expect(sphere.radius).toBe(-1);
  expect(sphere.center).toEqual(new Vector3());
  expect(new BufferAttribute(new Float32Array([1.25]), 1, true).getX(0)).toBe(
    1.25,
  );
});
