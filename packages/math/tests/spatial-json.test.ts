import { expect, it } from "vitest";
import { Box3, Sphere, Plane, Vector3 } from "../src/index.js";

it("round-trips finite r187 bounds and planes while retaining their vector objects", () => {
  const box = new Box3(),
    sphere = new Sphere(),
    plane = new Plane();
  const references = [box.min, box.max, sphere.center, plane.normal];
  expect(box.fromJSON({ min: [2, -3, 4], max: [5, 7, 8] }).toJSON()).toEqual({
    min: [2, -3, 4],
    max: [5, 7, 8],
  });
  expect(sphere.fromJSON({ radius: 2, center: [2, -3, 4] }).toJSON()).toEqual({
    radius: 2,
    center: [2, -3, 4],
  });
  expect(
    plane.fromJSON({ normal: [2, -3, 4], constant: -11 }).toJSON(),
  ).toEqual({ normal: [2, -3, 4], constant: -11 });
  expect(box.min).toBe(references[0]);
  expect(box.max).toBe(references[1]);
  expect(sphere.center).toBe(references[2]);
  expect(plane.normal).toBe(references[3]);
});

it("preserves empty and partly unbounded boxes through JSON text", () => {
  for (const box of [
    new Box3(),
    new Box3(new Vector3(-Infinity, 0, -1), new Vector3(2, Infinity, 1)),
  ]) {
    const saved = JSON.stringify(box);
    expect(new Box3().fromJSON(JSON.parse(saved)).equals(box)).toBe(true);
  }
});
