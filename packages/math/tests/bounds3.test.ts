import * as three from "three";
import { expect, it } from "vitest";
import { Box3, Matrix4, Sphere, Vector3 } from "../src/index.js";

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
