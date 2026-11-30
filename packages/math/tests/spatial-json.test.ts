import { expect, it } from "vitest";
import * as three from "three";
import { Box3, Sphere, Plane, Vector3 } from "../src/index.js";

it("round-trips finite r187 bounds and planes while retaining their vector objects", () => {
  const a = new three.Vector3(2, -3, 4),
    b = new three.Vector3(5, 7, 8);
  const box = new Box3(),
    sphere = new Sphere(),
    plane = new Plane();
  const references = [box.min, box.max, sphere.center, plane.normal];
  const rb = new three.Box3(a, b),
    rs = new three.Sphere(a, 2),
    rp = new three.Plane(a, -11);
  expect(box.fromJSON(rb.toJSON()).toJSON()).toEqual(rb.toJSON());
  expect(sphere.fromJSON(rs.toJSON()).toJSON()).toEqual(rs.toJSON());
  expect(plane.fromJSON(rp.toJSON()).toJSON()).toEqual(rp.toJSON());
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
