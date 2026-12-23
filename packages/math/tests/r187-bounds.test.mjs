import { expect, it } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function box(a, b) {
  components(a.min, b.min);
  components(a.max, b.max);
}
function sphere(a, b) {
  components(a.center, b.center);
  expect(a.radius).toBeCloseTo(b.radius, 10);
}

it("compares Box2 containment, expansion and disjoint intersection with r187", () => {
  const r187 = recording.inOrder("Box2 containment, expansion and disjoint");

  const a = new F.Box2();
  const other = new F.Box2();
  const p = new F.Vector2();
  const min = [-1, -2],
    max = [2, 3];
  const lo = new F.Vector2(...min);
  const hi = new F.Vector2(...max);
  box(a.set(lo, hi), { min: [-1, -2], max: [2, 3] });
  box(other.setFromCenterAndSize(hi, hi), { min: [1, 1.5], max: [3, 4.5] });
  expect(a.containsBox(other)).toBe(false);
  expect(a.intersectsBox(other)).toBe(true);
  box(a.intersect(other), { min: [1, 1.5], max: [2, 3] });
  box(a.union(other), { min: [1, 1.5], max: [3, 4.5] });
  expect(a.containsBox(other)).toBe(true);
  box(a.expandByPoint(lo), { min: [-1, -2], max: [3, 4.5] });
  box(a.expandByVector(hi), { min: [-3, -5], max: [5, 7.5] });
  box(a.expandByScalar(-0.5), { min: [-2.5, -4.5], max: [4.5, 7] });
  components(a.getCenter(p), [1, 1.25]);
  components(a.getSize(p), [7, 11.5]);
  for (const scale of [-2, 0, 1, 4]) {
    const v = hi.clone().multiplyScalar(scale);
    expect(a.containsPoint(v)).toBe(r187("containsPoint"));
    components(a.getParameter(v, p), r187("getParameter"));
    components(a.clampPoint(v, p), r187("clampPoint"));
    expect(a.distanceToPoint(v)).toBeCloseTo(r187("distanceToPoint"), 10);
  }
  box(other.copy(a), { min: [-2.5, -4.5], max: [4.5, 7] });
  expect(a.equals(other)).toBe(true);
  const saved = a.clone();
  box(a.translate(hi.clone().multiplyScalar(10)), {
    min: [17.5, 25.5],
    max: [24.5, 37],
  });
  box(saved, { min: [-2.5, -4.5], max: [4.5, 7] });
  expect(a.intersectsBox(other)).toBe(false);
  box(a.intersect(other), r187("b.intersect"));
  expect(a.isEmpty()).toBe(true);
  box(other.makeEmpty(), r187("makeEmpty"));
  components(a.getCenter(p), [0, 0]);
  components(a.getSize(p), [0, 0]);
});

it("compares Box3 containment, expansion and disjoint intersection with r187", () => {
  const r187 = recording.inOrder("Box3 containment, expansion and disjoint");

  const a = new F.Box3();
  const other = new F.Box3();
  const p = new F.Vector3();
  const min = [-1, -2, -3],
    max = [2, 3, 4];
  const lo = new F.Vector3(...min);
  const hi = new F.Vector3(...max);
  box(a.set(lo, hi), { min: [-1, -2, -3], max: [2, 3, 4] });
  box(other.setFromCenterAndSize(hi, hi), {
    min: [1, 1.5, 2],
    max: [3, 4.5, 6],
  });
  expect(a.containsBox(other)).toBe(false);
  expect(a.intersectsBox(other)).toBe(true);
  box(a.intersect(other), { min: [1, 1.5, 2], max: [2, 3, 4] });
  box(a.union(other), { min: [1, 1.5, 2], max: [3, 4.5, 6] });
  expect(a.containsBox(other)).toBe(true);
  box(a.expandByPoint(lo), { min: [-1, -2, -3], max: [3, 4.5, 6] });
  box(a.expandByVector(hi), { min: [-3, -5, -7], max: [5, 7.5, 10] });
  box(a.expandByScalar(-0.5), r187("expandByScalar"));
  components(a.getCenter(p), [1, 1.25, 1.5]);
  components(a.getSize(p), [7, 11.5, 16]);
  for (const scale of [-2, 0, 1, 4]) {
    const v = hi.clone().multiplyScalar(scale);
    expect(a.containsPoint(v)).toBe(r187("containsPoint"));
    components(a.getParameter(v, p), r187("getParameter"));
    components(a.clampPoint(v, p), r187("clampPoint"));
    expect(a.distanceToPoint(v)).toBeCloseTo(r187("distanceToPoint"), 10);
  }
  box(other.copy(a), r187("copy"));
  expect(a.equals(other)).toBe(true);
  const saved = a.clone();
  box(a.translate(hi.clone().multiplyScalar(10)), r187("translate"));
  box(saved, r187("copied"));
  expect(a.intersectsBox(other)).toBe(false);
  box(a.intersect(other), r187("b.intersect"));
  expect(a.isEmpty()).toBe(true);
  box(other.makeEmpty(), r187("makeEmpty"));
  components(a.getCenter(p), [0, 0, 0]);
  components(a.getSize(p), [0, 0, 0]);
});

it("bounds packed points in a sphere and round-trips both shapes", () => {
  const r187 = recording.inOrder("bounds packed points in a sphere");

  const a = new F.Box3();
  const s = new F.Sphere();
  const packed = [1, 4, 9, -3, 5, 2, 7, 3, -1];
  box(a.setFromArray(packed), { min: [-3, 3, -1], max: [7, 5, 9] });
  box(a.fromJSON({ min: [-3, 3, -1], max: [7, 5, 9] }), {
    min: [-3, 3, -1],
    max: [7, 5, 9],
  });
  sphere(a.getBoundingSphere(s), r187("getBoundingSphere"));
  sphere(s.fromJSON(r187("saved")), r187("t.fromJSON"));
  const c = new F.Sphere();
  sphere(c.set(new F.Vector3(1, -1, 0), 3), { center: [1, -1, 0], radius: 3 });
  const p = new F.Vector3();
  for (const x of [0, 2, 9, 34]) {
    const point = new F.Vector3(x, 1, 1);
    expect(c.containsPoint(point)).toBe(r187("containsPoint"));
    expect(c.distanceToPoint(point)).toBeCloseTo(r187("distanceToPoint"), 10);
    components(c.clampPoint(point, p), r187("clampPoint"));
    const plane = new F.Plane(new F.Vector3(1, 0, 0), -x);
    expect(plane.intersectsSphere(c)).toBe(r187("intersectsPlane"));
    expect(plane.intersectsBox(a)).toBe(r187("b.intersectsPlane"));
  }
  expect(c.intersectsBox(a)).toBe(false);
  expect(c.intersectsSphere(s)).toBe(true);
  sphere(c.expandByPoint(new F.Vector3(-5, 3, 5)), r187("expandByPoint"));
  sphere(c.union(s), r187("union"));
  box(c.getBoundingBox(a), r187("getBoundingBox"));
  sphere(s.copy(c), r187("copy"));
  expect(s.equals(c)).toBe(true);
  const copy = c.clone();
  sphere(c.translate(new F.Vector3(2, -1, 4)), r187("translate"));
  sphere(
    c.applyMatrix4(new F.Matrix4().makeScale(-1, 4, 5)),
    r187("applyMatrix4"),
  );
  sphere(copy, r187("ref"));
  sphere(c.makeEmpty(), { center: [0, 0, 0], radius: -1 });
  expect(c.isEmpty()).toBe(true);
});
