import * as T from "three";
import { expect, it } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";

function box(a, b) {
  components(a.min, b.min);
  components(a.max, b.max);
}
function sphere(a, b) {
  components(a.center, b.center);
  expect(a.radius).toBeCloseTo(b.radius, 10);
}

it("compares Box2 containment, expansion and disjoint intersection with r187", () => {
  const a = new F.Box2(),
    b = new T.Box2();
  const other = new F.Box2(),
    ref = new T.Box2();
  const p = new F.Vector2(),
    q = new T.Vector2();
  const min = [-1, -2],
    max = [2, 3];
  const lo = new F.Vector2(...min),
    low = new T.Vector2(...min);
  const hi = new F.Vector2(...max),
    high = new T.Vector2(...max);
  box(a.set(lo, hi), b.set(low, high));
  box(other.setFromCenterAndSize(hi, hi), ref.setFromCenterAndSize(high, high));
  expect(a.containsBox(other)).toBe(b.containsBox(ref));
  expect(a.intersectsBox(other)).toBe(b.intersectsBox(ref));
  box(a.intersect(other), b.intersect(ref));
  box(a.union(other), b.union(ref));
  expect(a.containsBox(other)).toBe(b.containsBox(ref));
  box(a.expandByPoint(lo), b.expandByPoint(low));
  box(a.expandByVector(hi), b.expandByVector(high));
  box(a.expandByScalar(-0.5), b.expandByScalar(-0.5));
  components(a.getCenter(p), b.getCenter(q));
  components(a.getSize(p), b.getSize(q));
  for (const scale of [-2, 0, 1, 4]) {
    const v = hi.clone().multiplyScalar(scale),
      w = high.clone().multiplyScalar(scale);
    expect(a.containsPoint(v)).toBe(b.containsPoint(w));
    components(a.getParameter(v, p), b.getParameter(w, q));
    components(a.clampPoint(v, p), b.clampPoint(w, q));
    expect(a.distanceToPoint(v)).toBeCloseTo(b.distanceToPoint(w), 10);
  }
  box(other.copy(a), ref.copy(b));
  expect(a.equals(other)).toBe(b.equals(ref));
  const saved = a.clone(),
    copied = b.clone();
  box(
    a.translate(hi.clone().multiplyScalar(10)),
    b.translate(high.clone().multiplyScalar(10)),
  );
  box(saved, copied);
  expect(a.intersectsBox(other)).toBe(b.intersectsBox(ref));
  box(a.intersect(other), b.intersect(ref));
  expect(a.isEmpty()).toBe(b.isEmpty());
  box(other.makeEmpty(), ref.makeEmpty());
  components(a.getCenter(p), b.getCenter(q));
  components(a.getSize(p), b.getSize(q));
});

it("compares Box3 containment, expansion and disjoint intersection with r187", () => {
  const a = new F.Box3(),
    b = new T.Box3();
  const other = new F.Box3(),
    ref = new T.Box3();
  const p = new F.Vector3(),
    q = new T.Vector3();
  const min = [-1, -2, -3],
    max = [2, 3, 4];
  const lo = new F.Vector3(...min),
    low = new T.Vector3(...min);
  const hi = new F.Vector3(...max),
    high = new T.Vector3(...max);
  box(a.set(lo, hi), b.set(low, high));
  box(other.setFromCenterAndSize(hi, hi), ref.setFromCenterAndSize(high, high));
  expect(a.containsBox(other)).toBe(b.containsBox(ref));
  expect(a.intersectsBox(other)).toBe(b.intersectsBox(ref));
  box(a.intersect(other), b.intersect(ref));
  box(a.union(other), b.union(ref));
  expect(a.containsBox(other)).toBe(b.containsBox(ref));
  box(a.expandByPoint(lo), b.expandByPoint(low));
  box(a.expandByVector(hi), b.expandByVector(high));
  box(a.expandByScalar(-0.5), b.expandByScalar(-0.5));
  components(a.getCenter(p), b.getCenter(q));
  components(a.getSize(p), b.getSize(q));
  for (const scale of [-2, 0, 1, 4]) {
    const v = hi.clone().multiplyScalar(scale),
      w = high.clone().multiplyScalar(scale);
    expect(a.containsPoint(v)).toBe(b.containsPoint(w));
    components(a.getParameter(v, p), b.getParameter(w, q));
    components(a.clampPoint(v, p), b.clampPoint(w, q));
    expect(a.distanceToPoint(v)).toBeCloseTo(b.distanceToPoint(w), 10);
  }
  box(other.copy(a), ref.copy(b));
  expect(a.equals(other)).toBe(b.equals(ref));
  const saved = a.clone(),
    copied = b.clone();
  box(
    a.translate(hi.clone().multiplyScalar(10)),
    b.translate(high.clone().multiplyScalar(10)),
  );
  box(saved, copied);
  expect(a.intersectsBox(other)).toBe(b.intersectsBox(ref));
  box(a.intersect(other), b.intersect(ref));
  expect(a.isEmpty()).toBe(b.isEmpty());
  box(other.makeEmpty(), ref.makeEmpty());
  components(a.getCenter(p), b.getCenter(q));
  components(a.getSize(p), b.getSize(q));
});

it("bounds packed points in a sphere and round-trips both shapes", () => {
  const a = new F.Box3(),
    b = new T.Box3();
  const s = new F.Sphere(),
    t = new T.Sphere();
  const packed = [1, 4, 9, -3, 5, 2, 7, 3, -1];
  box(a.setFromArray(packed), b.setFromArray(packed));
  const json = b.toJSON();
  box(a.fromJSON(json), b.fromJSON(json));
  sphere(a.getBoundingSphere(s), b.getBoundingSphere(t));
  const saved = t.toJSON();
  sphere(s.fromJSON(saved), t.fromJSON(saved));
  const c = new F.Sphere(),
    d = new T.Sphere();
  sphere(c.set(new F.Vector3(1, -1, 0), 3), d.set(new T.Vector3(1, -1, 0), 3));
  const p = new F.Vector3(),
    q = new T.Vector3();
  for (const x of [0, 2, 9, 34]) {
    const point = new F.Vector3(x, 1, 1),
      ref = new T.Vector3(x, 1, 1);
    expect(c.containsPoint(point)).toBe(d.containsPoint(ref));
    expect(c.distanceToPoint(point)).toBeCloseTo(d.distanceToPoint(ref), 10);
    components(c.clampPoint(point, p), d.clampPoint(ref, q));
    const plane = new F.Plane(new F.Vector3(1, 0, 0), -x),
      other = new T.Plane(new T.Vector3(1, 0, 0), -x);
    expect(plane.intersectsSphere(c)).toBe(d.intersectsPlane(other));
    expect(plane.intersectsBox(a)).toBe(b.intersectsPlane(other));
  }
  expect(c.intersectsBox(a)).toBe(d.intersectsBox(b));
  expect(c.intersectsSphere(s)).toBe(d.intersectsSphere(t));
  sphere(
    c.expandByPoint(new F.Vector3(-5, 3, 5)),
    d.expandByPoint(new T.Vector3(-5, 3, 5)),
  );
  sphere(c.union(s), d.union(t));
  box(c.getBoundingBox(a), d.getBoundingBox(b));
  sphere(s.copy(c), t.copy(d));
  expect(s.equals(c)).toBe(t.equals(d));
  const copy = c.clone(),
    ref = d.clone();
  sphere(
    c.translate(new F.Vector3(2, -1, 4)),
    d.translate(new T.Vector3(2, -1, 4)),
  );
  sphere(
    c.applyMatrix4(new F.Matrix4().makeScale(-1, 4, 5)),
    d.applyMatrix4(new T.Matrix4().makeScale(-1, 4, 5)),
  );
  sphere(copy, ref);
  sphere(c.makeEmpty(), d.makeEmpty());
  expect(c.isEmpty()).toBe(d.isEmpty());
});
