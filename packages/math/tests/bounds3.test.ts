import * as three from "three";
import { expect, it } from "vitest";
import { Box3, Capsule, Matrix4, Sphere, Vector3 } from "../src/index.js";

it("matches r187 box and sphere queries on packed 3D points", () => {
  const packed = [-8, 1, 2, 4, -3, 7, 9, 5, -6];
  const points = [0, 3, 6].map(
    (i) => new Vector3(packed[i], packed[i + 1], packed[i + 2]),
  );
  const refs = points.map((p) => new three.Vector3(p.x, p.y, p.z));
  const box = new Box3().setFromArray(packed),
    reference = new three.Box3().setFromPoints(refs);
  const sphere = new Sphere().setFromPoints(points),
    referenceSphere = new three.Sphere().setFromPoints(refs);
  expect(sphere.radius).toBeCloseTo(referenceSphere.radius, 12);
  for (const p of [...points, new Vector3(0, 0, 20)]) {
    const q = new three.Vector3(p.x, p.y, p.z);
    expect(box.containsPoint(p)).toBe(reference.containsPoint(q));
    expect(box.getParameter(p, new Vector3()).toArray()).toEqual(
      reference.getParameter(q, new three.Vector3()).toArray(),
    );
    expect(box.distanceToPoint(p)).toBeCloseTo(reference.distanceToPoint(q));
    expect(sphere.containsPoint(p)).toBe(referenceSphere.containsPoint(q));
    expect(sphere.distanceToPoint(p)).toBeCloseTo(
      referenceSphere.distanceToPoint(q),
    );
    expect(sphere.clampPoint(p, new Vector3()).distanceTo(p)).toBeCloseTo(
      referenceSphere.clampPoint(q, new three.Vector3()).distanceTo(q),
    );
  }
  expect(box.getCenter(new Vector3()).toArray()).toEqual(
    reference.getCenter(new three.Vector3()).toArray(),
  );
  expect(box.getSize(new Vector3()).toArray()).toEqual(
    reference.getSize(new three.Vector3()).toArray(),
  );
  expect(box.clone().setFromPoints(points).equals(box)).toBe(true);
  const small = new Box3().setFromCenterAndSize(
    new Vector3(),
    new Vector3(1, 2, 3),
  );
  expect(box.containsBox(small)).toBe(true);
  expect(small.clone().union(box).intersect(small).equals(small)).toBe(true);
  const translated = small
    .clone()
    .expandByScalar(2)
    .expandByVector(new Vector3(1, 2, 3))
    .translate(new Vector3(80, 0, 0));
  expect(translated.intersectsBox(box)).toBe(false);
  expect(box.clone().intersect(translated).isEmpty()).toBe(true);
  expect(new Box3().copy(small).equals(small)).toBe(true);
});

it("bounds transformed corners and contains spherical volumes under shear", () => {
  const m = new Matrix4();
  m.elements[4] = 2;
  m.elements[12] = 3;
  const bounds = new Box3().setFromArray([-1, -1, -1, 1, 1, 1]).applyMatrix4(m);
  expect(bounds.min.toArray()).toEqual([0, -1, -1]);
  expect(bounds.max.toArray()).toEqual([6, 1, 1]);
  const sphere = new Sphere(new Vector3(), 1).applyMatrix4(m);
  for (let i = 0; i < 64; i++)
    expect(
      sphere.containsPoint(
        new Vector3(Math.cos(i), Math.sin(i), 0).applyMatrix4(m),
      ),
    ).toBe(true);
  expect(sphere.intersectsBox(bounds)).toBe(true);
  expect(sphere.getBoundingBox(new Box3()).containsPoint(sphere.center)).toBe(
    true,
  );
});

it("handles empty, coincident and disjoint volumes without singular distances", () => {
  const a = new Sphere(),
    b = new Sphere(new Vector3(2, 0, 0), 1);
  expect(a.intersectsSphere(b)).toBe(false);
  expect(a.clone().applyMatrix4(new Matrix4()).isEmpty()).toBe(true);
  expect(a.distanceToPoint(b.center)).toBe(Infinity);
  expect(a.getBoundingBox(new Box3()).isEmpty()).toBe(true);
  expect(a.clone().union(b).equals(b)).toBe(true);
  expect(b.clone().union(a).equals(b)).toBe(true);
  expect(b.clone().union(b).equals(b)).toBe(true);
  expect(b.clone().union(new Sphere(b.center.clone(), 3)).radius).toBe(3);
  expect(b.clone().union(new Sphere(new Vector3(6, 0, 0), 1)).radius).toBe(3);
  expect(
    a.expandByPoint(new Vector3()).expandByPoint(new Vector3(2, 0, 0)).radius,
  ).toBe(1);
  expect(a.translate(new Vector3(1, 0, 0)).equals(b)).toBe(true);
  expect(a.setFromPoints([b.center], new Vector3()).radius).toBe(2);
  expect(a.setFromPoints([]).isEmpty()).toBe(true);
  const empty = new Box3().applyMatrix4(new Matrix4());
  expect(empty.getCenter(new Vector3()).toArray()).toEqual([0, 0, 0]);
  expect(empty.getSize(new Vector3()).toArray()).toEqual([0, 0, 0]);
  expect(empty.intersectsSphere(b)).toBe(false);
});

it("tests swept-sphere contact with box faces, edges and rounded corners", () => {
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(2, 2, 2));
  const c = new Capsule(new Vector3(-3, -1, 1), new Vector3(4, -1, 1), 1);
  expect(c.intersectsBox(box)).toBe(true);
  c.translate(new Vector3(0, -0.01, 0));
  expect(c.intersectsBox(box)).toBe(false);
  c.set(new Vector3(-2, 1, 1), new Vector3(4, 1, 1), 0);
  expect(c.intersectsBox(box)).toBe(true);
  c.set(new Vector3(-1, -1, -1), new Vector3(-1, -1, -1), 1.5);
  expect(c.intersectsBox(box)).toBe(false);
  c.radius = Math.sqrt(3);
  expect(c.intersectsBox(box)).toBe(true);
  expect(c.intersectsBox(new Box3())).toBe(false);
  const a = new Vector3(-2, 1, 0),
    b = new Vector3(1, -2, 0);
  c.set(a, b, 0.7);
  expect(c.intersectsBox(box)).toBe(false);
  c.set(b, a, 0.71);
  expect(c.intersectsBox(box)).toBe(true);
});

it("uses independent bounds and closed capsule contacts including collapsed segments", () => {
  const c = new Capsule();
  expect(c.containsPoint(new Vector3(1, 0.5, 0))).toBe(true);
  expect(c.getCenter(new Vector3()).toArray()).toEqual([0, 0.5, 0]);
  const bounds = c.getBoundingBox(new Box3());
  expect(bounds.min.toArray()).toEqual([-1, -1, -1]);
  expect(bounds.max.toArray()).toEqual([1, 2, 1]);
  const other = c.clone().translate(new Vector3(2, 0, 0));
  expect(c.intersectsCapsule(other)).toBe(true);
  other.translate(new Vector3(0.01, 0, 0));
  expect(c.intersectsCapsule(other)).toBe(false);
  const p = new Vector3(1, 2, 3);
  expect(
    new Capsule(p, p).translate(p).getCenter(new Vector3()).toArray(),
  ).toEqual([2, 4, 6]);
  other.radius = -1;
  expect(other.getBoundingBox(bounds).isEmpty()).toBe(true);
  expect(c.intersectsCapsule(other)).toBe(false);
  expect(other.containsPoint(other.axis.start)).toBe(false);
  expect(other.intersectsBox(new Box3())).toBe(false);
});

it("bounds eight perspective-divided corners for asymmetric GL, GPU and reversed frusta", () => {
  for (const [system, reversed] of [
    [three.WebGLCoordinateSystem, false],
    [three.WebGPUCoordinateSystem, false],
    [three.WebGPUCoordinateSystem, true],
  ] as const) {
    const reference = new three.Matrix4().makePerspective(
      -1,
      2,
      1.5,
      -0.5,
      1,
      20,
      system,
      reversed,
    );
    reference.multiply(new three.Matrix4().makeRotationY(0.23));
    const matrix = new Matrix4().fromArray(reference.elements);
    for (const [z0, z1] of [
      [-6, -2],
      [2, 6],
      [-2, 2],
    ]) {
      const native = new Box3(
        new Vector3(-1, -0.5, z0),
        new Vector3(1.5, 2, z1),
      );
      const expected = new three.Box3(
        new three.Vector3(...native.min.toArray()),
        new three.Vector3(...native.max.toArray()),
      ).applyMatrix4(reference);
      native.applyMatrix4(matrix);
      for (const corner of ["min", "max"] as const)
        for (const axis of ["x", "y", "z"] as const)
          expect(native[corner][axis]).toBeCloseTo(expected[corner][axis], 6);
    }
  }
});
