import { it, expect } from "vitest";
import * as T from "three";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";

function plane(a, b) {
  components(a.normal, b.normal);
  expect(a.constant).toBeCloseTo(b.constant, 10);
}

it("compares segment parameters and signed side tests before and after a rigid transform", () => {
  const a = new F.Line3(),
    b = new T.Line3();
  const ax = new F.Vector3(1, -3, 1),
    bx = new T.Vector3(1, -3, 1);
  const ay = new F.Vector3(2, 2, 4),
    by = new T.Vector3(2, 2, 4);
  const p = new F.Vector3(),
    q = new T.Vector3();
  const check = (line, ref) => {
    components(line.start, ref.start);
    components(line.end, ref.end);
  };
  check(a.set(ax, ay), b.set(bx, by));
  const original = a.clone(),
    expected = b.clone();
  components(a.getCenter(p), b.getCenter(q));
  components(a.delta(p), b.delta(q));
  expect(a.distanceSq()).toBe(b.distanceSq());
  expect(a.distance()).toBeCloseTo(b.distance(), 12);
  for (const t of [-1, 0.4, 2]) {
    components(a.at(t, p), b.at(t, q));
    components(
      a.closestPointToPoint(p, true, new F.Vector3()),
      b.closestPointToPoint(q, true, new T.Vector3()),
    );
  }
  const u = new F.Plane(),
    v = new T.Plane();
  plane(u.setComponents(0, 1, 0, 1), v.setComponents(0, 1, 0, 1));
  const copy = u.clone(),
    ref = v.clone();
  plane(u.set(new F.Vector3(1, 0, 0), -1), v.set(new T.Vector3(1, 0, 0), -1));
  expect(u.intersectsLine(a)).toBe(true);
  expect(u.intersectsLine(a, false)).toBe(v.intersectsLine(b));
  plane(u.copy(copy), v.copy(ref));
  expect(u.equals(copy)).toBe(v.equals(ref));
  expect(u.intersectsLine(a)).toBe(true);
  expect(u.intersectsLine(a, false)).toBe(v.intersectsLine(b));
  components(u.intersectLine(a, p), v.intersectLine(b, q));
  components(u.coplanarPoint(p), v.coplanarPoint(q));
  plane(u.negate(), v.negate());
  plane(
    u.setFromNormalAndCoplanarPoint(new F.Vector3(0, 0, 1), ay),
    v.setFromNormalAndCoplanarPoint(new T.Vector3(0, 0, 1), by),
  );
  expect(u.distanceToPoint(ax)).toBeCloseTo(v.distanceToPoint(bx), 12);
  const s = new F.Sphere(ax, 2),
    t = new T.Sphere(bx, 2);
  expect(u.distanceToSphere(s)).toBeCloseTo(v.distanceToSphere(t), 12);
  expect(u.intersectsSphere(s)).toBe(v.intersectsSphere(t));
  expect(u.intersectsBox(new F.Box3(ax, ay))).toBe(
    v.intersectsBox(new T.Box3(bx, by)),
  );
  components(u.projectPoint(ax, p), v.projectPoint(bx, q));
  plane(u.translate(ax), v.translate(bx));
  const m = new F.Matrix4().makeRotationY(0.5).setPosition(3, 4, 5),
    n = new T.Matrix4().makeRotationY(0.5).setPosition(3, 4, 5);
  plane(u.applyMatrix4(m), v.applyMatrix4(n));
  check(a.applyMatrix4(m), b.applyMatrix4(n));
  expect(a.equals(original)).toBe(b.equals(expected));
  check(a.copy(original), b.copy(expected));
  const saved = v.toJSON();
  plane(u.fromJSON(saved), v.fromJSON(saved));
});

it("distinguishes ray hits, misses and parallel offsets after recasting", () => {
  const a = new F.Ray(),
    b = new T.Ray();
  const check = (r, t) => {
    components(r.origin, t.origin);
    components(r.direction, t.direction);
  };
  check(
    a.set(new F.Vector3(3, 1, 1), new F.Vector3(-1, 0, 0)),
    b.set(new T.Vector3(3, 1, 1), new T.Vector3(-1, 0, 0)),
  );
  const saved = a.clone(),
    ref = b.clone();
  check(a.recast(0.75), b.recast(0.75));
  for (const data of [
    [1, 0, 0, -1],
    [1, 0, 0, -5],
    [0, 1, 0, -2],
    [0, 1, 0, -1],
  ]) {
    const plane = new F.Plane().setComponents(...data),
      target = new T.Plane().setComponents(...data);
    expect(a.intersectsPlane(plane)).toBe(b.intersectsPlane(target));
    expect(a.distanceToPlane(plane)).toBe(b.distanceToPlane(target));
  }
  check(a.lookAt(new F.Vector3(7, 8, 3)), b.lookAt(new T.Vector3(7, 8, 3)));
  expect(a.distanceSqToPoint(new F.Vector3(5, 4, 3))).toBeCloseTo(
    b.distanceSqToPoint(new T.Vector3(5, 4, 3)),
    12,
  );
  check(
    a.applyMatrix4(new F.Matrix4().makeRotationZ(-0.3)),
    b.applyMatrix4(new T.Matrix4().makeRotationZ(-0.3)),
  );
  expect(a.equals(saved)).toBe(b.equals(ref));
  check(a.copy(saved), b.copy(ref));
});

it("checks triangle winding, barycentric interpolation and static queries in r187", () => {
  const values = [
    [1, 2, 3],
    [4, 0, 1],
    [0, 3, 6],
  ];
  const x = values.map((p) => new F.Vector3(...p)),
    y = values.map((p) => new T.Vector3(...p));
  const a = new F.Triangle(),
    b = new T.Triangle();
  const check = (u, v) => {
    components(u.a, v.a);
    components(u.b, v.b);
    components(u.c, v.c);
  };
  check(a.set(...x), b.set(...y));
  const copy = a.clone(),
    ref = b.clone();
  check(
    a.setFromPointsAndIndices(x, 1, 0, 2),
    b.setFromPointsAndIndices(y, 1, 0, 2),
  );
  expect(a.equals(copy)).toBe(b.equals(ref));
  check(a.copy(copy), b.copy(ref));
  plane(a.getPlane(new F.Plane()), b.getPlane(new T.Plane()));
  const p = new F.Vector3(),
    q = new T.Vector3();
  components(a.getNormal(p), T.Triangle.getNormal(...y, q));
  for (const point of [
    [1, 2, 3],
    [2, 1, 4],
    [0, 0, 0],
    [-1, 2, 3],
  ]) {
    const v = new F.Vector3(...point),
      w = new T.Vector3(...point);
    components(a.getBarycoord(v, p), T.Triangle.getBarycoord(w, ...y, q));
    expect(a.containsPoint(v)).toBe(T.Triangle.containsPoint(w, ...y));
    expect(a.isFrontFacing(v)).toBe(T.Triangle.isFrontFacing(...y, w));
    expect(a.isFrontFacing(v)).toBe(b.isFrontFacing(w));
    components(
      a.getInterpolation(v, x[2], x[1], x[0], p),
      b.getInterpolation(w, y[2], y[1], y[0], q),
    );
    const box = new F.Box3().setFromCenterAndSize(v, new F.Vector3(1, 1, 1));
    const other = new T.Box3().setFromCenterAndSize(w, new T.Vector3(1, 1, 1));
    expect(F.boxIntersectsTriangle(box, a)).toBe(b.intersectsBox(other));
  }
});

it("keeps the six frustum planes independent after copying and cloning", () => {
  const planes = [
    [1, 0, 0, 2],
    [-1, 0, 0, 3],
    [0, 1, 0, 4],
    [0, -1, 0, 5],
    [0, 0, 1, 6],
    [0, 0, -1, 7],
  ];
  const a = new F.Frustum(),
    b = new T.Frustum();
  a.set(...planes.map((p) => new F.Plane().setComponents(...p)));
  b.set(...planes.map((p) => new T.Plane().setComponents(...p)));
  const source = a.clone(),
    ref = b.clone();
  a.planes.fill(0);
  b.planes.forEach((p) => p.setComponents(0, 0, 0, 0));
  a.copy(source);
  b.copy(ref);
  for (const x of [-3, -2, 1, 3, 4, 5]) {
    const p = new F.Vector3(x, 1, 2),
      q = new T.Vector3(x, 1, 2);
    expect(a.containsPoint(p)).toBe(b.containsPoint(q));
    expect(a.intersectsSphere(p, 1)).toBe(
      b.intersectsSphere(new T.Sphere(q, 1)),
    );
    const low = new F.Vector3(x - 1, 0, 1),
      high = new F.Vector3(x + 1, 2, 3);
    expect(a.intersectsBox(low, high)).toBe(
      b.intersectsBox(
        new T.Box3(
          new T.Vector3(...low.toArray()),
          new T.Vector3(...high.toArray()),
        ),
      ),
    );
  }
});

it("distinguishes closed-segment contact from strict plane crossings", () => {
  const plane = new F.Plane(),
    reference = new T.Plane();
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, -1],
    [2, 3],
    [1, -2],
    [-3, 2],
  ]) {
    const line = new F.Line3(new F.Vector3(x, 0, 0), new F.Vector3(y, 1, 0));
    const segment = new T.Line3(new T.Vector3(x, 0, 0), new T.Vector3(y, 1, 0));
    expect(plane.intersectsLine(line, false)).toBe(
      reference.intersectsLine(segment),
    );
    expect(plane.intersectsLine(line)).toBe(
      reference.intersectLine(segment, new T.Vector3()) !== null,
    );
  }
});
