import { expect, it } from "vitest";
import { Box2, Vector2 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches Three.js bounds for empty, singleton and multi-point sets", () => {
  const r187 = recording.inOrder("Three.js bounds for empty, singleton");

  const points = [new Vector2(-2, 4), new Vector2(1, 1), new Vector2(5, -1)];
  for (let count = 0; count <= points.length; count++) {
    const set = points.slice(0, count);
    const box = new Box2().setFromPoints(set);
    expect(box.isEmpty()).toBe(r187("isEmpty"));
    for (const method of ["getCenter", "getSize"] as const) {
      const { x, y } = box[method](new Vector2());
      expect([x, y]).toEqual(r187("method"));
    }
    for (const point of points) {
      expect(box.containsPoint(point)).toBe(r187("containsPoint"));
      expect(box.distanceToPoint(point)).toBe(r187("distanceToPoint"));
      for (const method of ["getParameter", "clampPoint"] as const) {
        const { x, y } = box[method](point, new Vector2());
        expect([x, y]).toEqual(r187("ref.method"));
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
