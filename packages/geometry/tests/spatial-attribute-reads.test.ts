import {
  Box3,
  Sphere,
  Triangle,
  Vector2,
  Vector3,
  Vector4,
} from "@fourjs/math";
import * as ref from "three";
import { expect, it } from "vitest";
import { BufferAttribute } from "../src/index.js";

it("matches decoded r187 attribute bounds, indexed winding and enclosing spheres", () => {
  const array = new Int8Array([
    -128, 0, 10, 111, 117, -60, 0, 31, 77, 127, -3, -21,
  ]);
  const attr = new BufferAttribute(array, 4, true);
  const oracle = new ref.BufferAttribute(array, 4, true);
  expect(attr.getW(2)).toBe(oracle.getW(2));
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
  const expected = ref.Triangle.getInterpolatedAttribute(
    oracle,
    2,
    0,
    1,
    new ref.Vector3(...weights.toArray()),
    new ref.Vector4(),
  ).toArray();
  for (const target of [new Vector2(), new Vector3(), new Vector4()]) {
    expect(
      Triangle.getInterpolatedAttribute(attr, 2, 0, 1, weights, target),
    ).toBe(target);
    expect(target.toArray()).toEqual(
      expected.slice(0, target.toArray().length),
    );
  }
  const box = new Box3().setFromBufferAttribute(attr);
  const refBox = new ref.Box3().setFromBufferAttribute(oracle);
  expect(box.min.toArray()).toEqual(refBox.min.toArray());
  expect(box.max.toArray()).toEqual(refBox.max.toArray());
  const sphere = box.getBoundingSphere(new Sphere());
  const refSphere = refBox.getBoundingSphere(new ref.Sphere());
  expect(sphere.center.toArray()).toEqual(refSphere.center.toArray());
  expect(sphere.radius).toBeCloseTo(refSphere.radius, 14);
  const triangle = new Triangle().setFromAttributeAndIndices(attr, 2, 0, 1);
  const refTri = new ref.Triangle().setFromAttributeAndIndices(oracle, 2, 0, 1);
  for (const k of ["a", "b", "c"] as const)
    expect(triangle[k].toArray()).toEqual(refTri[k].toArray());
  triangle.setFromPointsAndIndices(
    [triangle.a, triangle.b, triangle.c],
    1,
    2,
    1,
  );
  expect(triangle.a.toArray()).toEqual(refTri.b.toArray());
  expect(triangle.b.toArray()).toEqual(refTri.c.toArray());
  expect(triangle.c.toArray()).toEqual(refTri.b.toArray());
  box
    .setFromBufferAttribute(new BufferAttribute(new Float32Array(), 3))
    .getBoundingSphere(sphere);
  expect(sphere.radius).toBe(-1);
  expect(sphere.center).toEqual(new Vector3());
  expect(new BufferAttribute(new Float32Array([1.25]), 1, true).getX(0)).toBe(
    1.25,
  );
});
