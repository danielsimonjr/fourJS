import { expect, it } from "vitest";
import { Line3, Matrix4, Plane, Triangle, Vector3 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches the oriented plane of a triangle and keeps non-unit normals meaningful", () => {
  const r187 = recording.inOrder("the oriented plane of a triangle and keeps");

  const a = new Vector3(1, 2, 3),
    b = new Vector3(2, 3, 5),
    c = new Vector3(4, 0, 4);
  const p = new Plane().setFromCoplanarPoints(a, b, c);
  const sample = new Vector3(0, 4, 1);
  expect(p.distanceToPoint(sample)).toBeCloseTo(r187("distanceToPoint"), 12);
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
  const r187 = recording.inOrder("native 3D triangle projection and closest");

  const tri = new Triangle(
    new Vector3(0, 0, 2),
    new Vector3(3, 0, 2),
    new Vector3(0, 2, 2),
  );
  const out = new Vector3();
  expect(tri.getArea()).toBe(3);
  expect(tri.getMidpoint(out).toArray()).toEqual(r187("getMidpoint"));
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
    const want = r187("want");
    const got = tri.closestPointToPoint(p, out);
    expect(got.x).toBeCloseTo(want.x);
    expect(got.y).toBeCloseTo(want.y);
    expect(got.z).toBeCloseTo(want.z);
    expect(tri.containsPoint(p)).toBe(r187("containsPoint"));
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
  // Four values per vertex, with the position after one leading value.
  const data = new Float32Array([99, 1, 2, 3, 99, 4, 5, 6, 99, 7, 8, 9]);
  const positions = {
    itemSize: 3,
    getX: (i: number) => data[4 * i + 1],
    getY: (i: number) => data[4 * i + 2],
    getZ: (i: number) => data[4 * i + 3],
    getComponent: (i: number, component: number) => data[4 * i + 1 + component],
  };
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
