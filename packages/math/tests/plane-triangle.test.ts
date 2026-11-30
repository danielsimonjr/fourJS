import * as reference from "three";
import { expect, it } from "vitest";
import { Line3, Matrix4, Plane, Triangle, Vector3 } from "../src/index.js";

it("matches the oriented plane of a triangle and keeps non-unit normals meaningful", () => {
  const a = new Vector3(1, 2, 3),
    b = new Vector3(2, 3, 5),
    c = new Vector3(4, 0, 4);
  const p = new Plane().setFromCoplanarPoints(a, b, c);
  const toRef = (v: Vector3) => new reference.Vector3(v.x, v.y, v.z);
  const ref = new reference.Plane().setFromCoplanarPoints(
    toRef(a),
    toRef(b),
    toRef(c),
  );
  const sample = new Vector3(0, 4, 1);
  expect(p.distanceToPoint(sample)).toBeCloseTo(
    ref.distanceToPoint(toRef(sample)),
    12,
  );
  const q = p.projectPoint(sample, new Vector3());
  expect(p.distanceToPoint(q)).toBeCloseTo(0);
  expect(p.clone().negate().negate().equals(p)).toBe(true);
  expect(new Plane().copy(p).equals(p)).toBe(true);
  const scaled = new Plane().setComponents(0, 2, 0, -6);
  expect(scaled.distanceToPoint(new Vector3())).toBe(-3);
  expect(scaled.coplanarPoint(q).y).toBe(3);
  expect(scaled.normalize().translate(new Vector3(0, 2, 0)).constant).toBe(-5);
  const m = new Matrix4();
  m.elements[13] = 2;
  expect(scaled.applyMatrix4(m).constant).toBe(-7);
  expect(
    scaled.distanceToSphere({ center: new Vector3(0, 9, 0), radius: 1 }),
  ).toBe(1);
  expect(
    scaled.intersectsSphere({ center: new Vector3(0, 8, 0), radius: 1 }),
  ).toBe(true);
  expect(
    scaled.intersectsBox({
      min: new Vector3(0, 0, 0),
      max: new Vector3(1, 7, 1),
    }),
  ).toBe(true);
  expect(
    scaled.intersectsBox({ min: new Vector3(1, 0, 0), max: new Vector3() }),
  ).toBe(false);
  const line = new Line3(new Vector3(0, 4, 0), new Vector3(0, 10, 0));
  expect(scaled.intersectLine(line, q)?.y).toBe(7);
  expect(scaled.intersectsLine(line)).toBe(true);
  line.start.y = line.end.y = 7;
  expect(scaled.intersectLine(line, q)).toEqual(line.start);
  line.start.y = line.end.y = 5;
  expect(scaled.intersectLine(line, q)).toBeNull();
  line.end.y = 4;
  expect(scaled.intersectLine(line, q)).toBeNull();
});

it("matches native 3D triangle projection and closest points across face, edge and vertex regions", () => {
  const tri = new Triangle(
    new Vector3(0, 0, 2),
    new Vector3(3, 0, 2),
    new Vector3(0, 2, 2),
  );
  const ref = new reference.Triangle(
    ...([tri.a, tri.b, tri.c].map(
      (v) => new reference.Vector3(v.x, v.y, v.z),
    ) as [reference.Vector3, reference.Vector3, reference.Vector3]),
  );
  const out = new Vector3();
  expect(tri.getArea()).toBe(ref.getArea());
  expect(tri.getMidpoint(out).toArray()).toEqual(
    ref.getMidpoint(new reference.Vector3()).toArray(),
  );
  expect(tri.getPlane(new Plane()).normal.z).toBe(1);
  expect(tri.isFrontFacing(new Vector3(0, 0, -1))).toBe(true);
  expect(new Triangle().copy(tri).equals(tri.clone())).toBe(true);
  for (const p of [
    new Vector3(0.5, 0.5, 6),
    new Vector3(1, -1, -3),
    new Vector3(-2, 4, 0),
    new Vector3(5, 2, 1),
    tri.a,
  ]) {
    const q = new reference.Vector3(p.x, p.y, p.z);
    const want = ref.closestPointToPoint(q, new reference.Vector3());
    const got = tri.closestPointToPoint(p, out);
    expect(got.x).toBeCloseTo(want.x);
    expect(got.y).toBeCloseTo(want.y);
    expect(got.z).toBeCloseTo(want.z);
    expect(tri.containsPoint(p)).toBe(ref.containsPoint(q));
    expect(tri.getInterpolation(p, tri.a, tri.b, tri.c, out)?.x).toBeCloseTo(
      p.x,
    );
  }
  const collapsed = new Triangle();
  expect(collapsed.getBarycoord(tri.a, out)).toBeNull();
  expect(
    collapsed.getInterpolation(tri.a, tri.a, tri.b, tri.c, out),
  ).toBeNull();
  expect(collapsed.closestPointToPoint(tri.a, out).length()).toBe(0);
});

it("intersects unbounded slabs with zero normal components", () => {
  const box = {
    min: new Vector3(-Infinity, 2, -4),
    max: new Vector3(Infinity, 5, Infinity),
  };
  for (const y of [2, 3, 5, 6]) {
    expect(new Plane(new Vector3(-0, -1, 0), y).intersectsBox(box)).toBe(
      y <= 5,
    );
  }
  expect(new Plane(new Vector3(1, 0, 1), -999).intersectsBox(box)).toBe(true);
});

it("reads interleaved positions and interpolates a reordered triangle", () => {
  const data = new reference.InterleavedBuffer(
    new Float32Array([99, 1, 2, 3, 99, 4, 5, 6, 99, 7, 8, 9]),
    4,
  );
  const positions = new reference.InterleavedBufferAttribute(data, 3, 1);
  const triangle = new Triangle().setFromAttributeAndIndices(
    positions,
    2,
    0,
    1,
  );
  expect(triangle.a.toArray()).toEqual([7, 8, 9]);
  triangle.setFromPointsAndIndices(
    [triangle.a, triangle.b, triangle.c],
    2,
    0,
    1,
  );
  expect(triangle.c.toArray()).toEqual([1, 2, 3]);
  const target = new Vector3(0.5, 0.25, 0.25);
  expect(
    Triangle.getInterpolatedAttribute(
      positions,
      2,
      0,
      1,
      target,
      target,
    ).toArray(),
  ).toEqual([4.75, 5.75, 6.75]);
});
