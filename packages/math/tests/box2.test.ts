import * as three from "three";
import { expect, it } from "vitest";
import { Box2, Vector2 } from "../src/index.js";

it("matches Three.js bounds for empty, singleton and multi-point sets", () => {
  const points = [new Vector2(-2, 4), new Vector2(1, 1), new Vector2(5, -1)];
  const referencePoint = (v: Vector2) => new three.Vector2(v.x, v.y);
  for (let count = 0; count <= points.length; count++) {
    const set = points.slice(0, count);
    const box = new Box2().setFromPoints(set);
    const ref = new three.Box2().setFromPoints(set.map(referencePoint));
    expect(box.isEmpty()).toBe(ref.isEmpty());
    for (const method of ["getCenter", "getSize"] as const) {
      const { x, y } = box[method](new Vector2());
      expect([x, y]).toEqual(ref[method](new three.Vector2()).toArray());
    }
    for (const point of points) {
      const p = referencePoint(point);
      expect(box.containsPoint(point)).toBe(ref.containsPoint(p));
      expect(box.distanceToPoint(point)).toBe(ref.distanceToPoint(p));
      for (const method of ["getParameter", "clampPoint"] as const) {
        const { x, y } = box[method](point, new Vector2());
        expect([x, y]).toEqual(ref[method](p, new three.Vector2()).toArray());
      }
    }
  }
});

it("updates and intersects inclusive bounds while retaining independent cloned corners", () => {
  const box = new Box2().setFromCenterAndSize(
    new Vector2(3, 5),
    new Vector2(2, 4),
  );
  const original = box.clone();
  expect(
    box
      .expandByScalar(1)
      .expandByVector(new Vector2(2, 3))
      .translate(new Vector2(-1, -1)),
  ).toBe(box);
  expect(box.min).toEqual(new Vector2(-2, -2));
  expect(box.max).toEqual(new Vector2(6, 10));
  expect(box.containsBox(original)).toBe(true);
  expect(box.intersectsBox(original)).toBe(true);
  expect(box.intersect(original).equals(original)).toBe(true);
  const far = new Box2(new Vector2(20, 20), new Vector2(21, 21));
  expect(box.intersect(far).isEmpty()).toBe(true);
  expect(box.union(original).equals(original)).toBe(true);
  expect(box.copy(far).equals(far)).toBe(true);
  expect(box.min).not.toBe(far.min);
});
