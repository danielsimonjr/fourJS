import { it, expect } from "vitest";
import * as F from "../src/index.js";
import { components } from "./r187-components.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function plane(a, b) {
  components(a.normal, b.normal);
  expect(a.constant).toBeCloseTo(b.constant, 10);
}

it("compares segment parameters and signed side tests before and after a rigid transform", () => {
  const r187 = recording.inOrder("segment parameters and signed side tests");

  const a = new F.Line3();
  const ax = new F.Vector3(1, -3, 1);
  const ay = new F.Vector3(2, 2, 4);
  const p = new F.Vector3();
  const check = (line, ref) => {
    components(line.start, ref.start);
    components(line.end, ref.end);
  };
  check(a.set(ax, ay), { start: [1, -3, 1], end: [2, 2, 4] });
  const original = a.clone();
  components(a.getCenter(p), [1.5, -0.5, 2.5]);
  components(a.delta(p), [1, 5, 3]);
  expect(a.distanceSq()).toBe(35);
  expect(a.distance()).toBeCloseTo(r187("distance"), 12);
  for (const t of [-1, 0.4, 2]) {
    components(a.at(t, p), r187("at"));
    components(
      a.closestPointToPoint(p, true, new F.Vector3()),
      r187("closestPointToPoint"),
    );
  }
  const u = new F.Plane();
  plane(u.setComponents(0, 1, 0, 1), { normal: [0, 1, 0], constant: 1 });
  const copy = u.clone();
  plane(u.set(new F.Vector3(1, 0, 0), -1), { normal: [1, 0, 0], constant: -1 });
  expect(u.intersectsLine(a)).toBe(true);
  expect(u.intersectsLine(a, false)).toBe(false);
  plane(u.copy(copy), { normal: [0, 1, 0], constant: 1 });
  expect(u.equals(copy)).toBe(true);
  expect(u.intersectsLine(a)).toBe(true);
  expect(u.intersectsLine(a, false)).toBe(true);
  components(u.intersectLine(a, p), [1.4, -1, 2.2]);
  components(u.coplanarPoint(p), [-0, -1, -0]);
  plane(u.negate(), { normal: [-0, -1, -0], constant: -1 });
  plane(u.setFromNormalAndCoplanarPoint(new F.Vector3(0, 0, 1), ay), {
    normal: [0, 0, 1],
    constant: -4,
  });
  expect(u.distanceToPoint(ax)).toBeCloseTo(-3, 12);
  const s = new F.Sphere(ax, 2);
  expect(u.distanceToSphere(s)).toBeCloseTo(-5, 12);
  expect(u.intersectsSphere(s)).toBe(false);
  expect(u.intersectsBox(new F.Box3(ax, ay))).toBe(true);
  components(u.projectPoint(ax, p), [1, -3, 4]);
  plane(u.translate(ax), { normal: [0, 0, 1], constant: -5 });
  const m = new F.Matrix4().makeRotationY(0.5).setPosition(3, 4, 5);
  plane(u.applyMatrix4(m), r187("applyMatrix4"));
  check(a.applyMatrix4(m), r187("b.applyMatrix4"));
  expect(a.equals(original)).toBe(false);
  check(a.copy(original), { start: [1, -3, 1], end: [2, 2, 4] });
  plane(u.fromJSON(r187("saved")), r187("fromJSON"));
});

it("distinguishes ray hits, misses and parallel offsets after recasting", () => {
  const r187 = recording.inOrder("distinguishes ray hits, misses and parallel");

  const a = new F.Ray();
  const check = (r, t) => {
    components(r.origin, t.origin);
    components(r.direction, t.direction);
  };
  check(a.set(new F.Vector3(3, 1, 1), new F.Vector3(-1, 0, 0)), {
    origin: [3, 1, 1],
    direction: [-1, 0, 0],
  });
  const saved = a.clone();
  check(a.recast(0.75), r187("recast"));
  for (const data of [
    [1, 0, 0, -1],
    [1, 0, 0, -5],
    [0, 1, 0, -2],
    [0, 1, 0, -1],
  ]) {
    const plane = new F.Plane().setComponents(...data);
    expect(a.intersectsPlane(plane)).toBe(r187("intersectsPlane"));
    expect(a.distanceToPlane(plane)).toBe(r187("distanceToPlane"));
  }
  check(a.lookAt(new F.Vector3(7, 8, 3)), r187("lookAt"));
  expect(a.distanceSqToPoint(new F.Vector3(5, 4, 3))).toBeCloseTo(
    r187("distanceSqToPoint"),
    12,
  );
  check(
    a.applyMatrix4(new F.Matrix4().makeRotationZ(-0.3)),
    r187("applyMatrix4"),
  );
  expect(a.equals(saved)).toBe(false);
  check(a.copy(saved), { origin: [3, 1, 1], direction: [-1, 0, 0] });
});

it("checks triangle winding, barycentric interpolation and static queries in r187", () => {
  const r187 = recording.inOrder("checks triangle winding, barycentric");

  const values = [
    [1, 2, 3],
    [4, 0, 1],
    [0, 3, 6],
  ];
  const x = values.map((p) => new F.Vector3(...p));
  const a = new F.Triangle();
  const check = (u, v) => {
    components(u.a, v.a);
    components(u.b, v.b);
    components(u.c, v.c);
  };
  check(a.set(...x), { a: [1, 2, 3], b: [4, 0, 1], c: [0, 3, 6] });
  const copy = a.clone();
  check(a.setFromPointsAndIndices(x, 1, 0, 2), {
    a: [4, 0, 1],
    b: [1, 2, 3],
    c: [0, 3, 6],
  });
  expect(a.equals(copy)).toBe(false);
  check(a.copy(copy), { a: [1, 2, 3], b: [4, 0, 1], c: [0, 3, 6] });
  plane(a.getPlane(new F.Plane()), r187("getPlane"));
  const p = new F.Vector3();
  components(a.getNormal(p), r187("getNormal"));
  for (const point of [
    [1, 2, 3],
    [2, 1, 4],
    [0, 0, 0],
    [-1, 2, 3],
  ]) {
    const v = new F.Vector3(...point);
    components(a.getBarycoord(v, p), r187("getBarycoord"));
    expect(a.containsPoint(v)).toBe(r187("containsPoint"));
    expect(a.isFrontFacing(v)).toBe(r187("isFrontFacing"));
    expect(a.isFrontFacing(v)).toBe(r187("b.isFrontFacing"));
    components(
      a.getInterpolation(v, x[2], x[1], x[0], p),
      r187("getInterpolation"),
    );
    const box = new F.Box3().setFromCenterAndSize(v, new F.Vector3(1, 1, 1));
    expect(F.boxIntersectsTriangle(box, a)).toBe(r187("intersectsBox"));
  }
});

it("keeps the six frustum planes independent after copying and cloning", () => {
  const r187 = recording.inOrder("keeps the six frustum planes independent");

  const planes = [
    [1, 0, 0, 2],
    [-1, 0, 0, 3],
    [0, 1, 0, 4],
    [0, -1, 0, 5],
    [0, 0, 1, 6],
    [0, 0, -1, 7],
  ];
  const a = new F.Frustum();
  a.set(...planes.map((p) => new F.Plane().setComponents(...p)));
  const source = a.clone();
  a.planes.fill(0);
  a.copy(source);
  for (const x of [-3, -2, 1, 3, 4, 5]) {
    const p = new F.Vector3(x, 1, 2);
    expect(a.containsPoint(p)).toBe(r187("containsPoint"));
    expect(a.intersectsSphere(p, 1)).toBe(r187("intersectsSphere"));
    const low = new F.Vector3(x - 1, 0, 1),
      high = new F.Vector3(x + 1, 2, 3);
    expect(a.intersectsBox(low, high)).toBe(r187("intersectsBox"));
  }
});

it("distinguishes closed-segment contact from strict plane crossings", () => {
  const r187 = recording.inOrder("distinguishes closed-segment contact");

  const plane = new F.Plane();
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, -1],
    [2, 3],
    [1, -2],
    [-3, 2],
  ]) {
    const line = new F.Line3(new F.Vector3(x, 0, 0), new F.Vector3(y, 1, 0));
    expect(plane.intersectsLine(line, false)).toBe(r187("intersectsLine"));
    expect(plane.intersectsLine(line)).toBe(r187("intersectLine") !== null);
  }
});
