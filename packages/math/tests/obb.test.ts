import * as T from "three";
import { OBB as Reference } from "three/addons/math/OBB.js";
import { describe, expect, it } from "vitest";
import { Box3, Matrix3, Matrix4, OBB, Ray, Vector3 } from "../src/index.js";
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const tv = (p: Vector3) => new T.Vector3(p.x, p.y, p.z);
const reference = (b: OBB) =>
  new Reference(
    tv(b.center),
    tv(b.halfSize),
    new T.Matrix3().fromArray(Array.from(b.rotation.elements)),
  );
function corners(b: OBB): Vector3[] {
  const points: Vector3[] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1])
        points.push(
          v(x * b.halfSize.x, y * b.halfSize.y, z * b.halfSize.z)
            .applyMatrix3(b.rotation)
            .add(b.center),
        );
  return points;
}

describe("oriented bounds", () => {
  it("agrees with r187 on overlap, closest points and non-unit ray intersections", () => {
    let seed = 192;
    const n = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const random = () => v(n() * 4 - 2, n() * 4 - 2, n() * 4 - 2);
    const make = () =>
      new OBB(
        random(),
        v(n() + 0.1, n() + 0.2, n() + 0.05),
        new Matrix3().setFromMatrix4(
          new Matrix4().makeRotationAxis(random().normalize(), 6 * n()),
        ),
      );
    let overlap = 0,
      hits = 0;
    for (let i = 0; i < 300; i++) {
      const a = make(),
        b = make(),
        ra = reference(a),
        rb = reference(b);
      const p = random(),
        np = tv(p);
      expect(a.intersectsOBB(b)).toBe(ra.intersectsOBB(rb));
      if (a.intersectsOBB(b)) overlap++;
      expect(a.containsPoint(p)).toBe(ra.containsPoint(np));
      const q = ra.clampPoint(np, new T.Vector3());
      expect(tv(a.clampPoint(p, v())).distanceTo(q)).toBeLessThan(1e-12);
      expect(a.intersectsSphere({ center: p, radius: 0.7 })).toBe(
        ra.intersectsSphere(new T.Sphere(np, 0.7)),
      );
      const ray = new Ray(p, random().scale(3)),
        tr = new T.Ray(np, tv(ray.direction).normalize());
      const hit = a.intersectRay(ray, v()),
        expected = ra.intersectRay(tr, new T.Vector3());
      expect(a.intersectsRay(ray)).toBe(expected !== null);
      if (hit && expected) {
        hits++;
        expect(tv(hit).distanceTo(expected)).toBeLessThan(1e-11);
      } else expect(hit).toBe(null);
      const bounds = b.getBoundingBox(new Box3());
      expect(a.intersectsBox3(bounds)).toBe(
        ra.intersectsBox3(new T.Box3(tv(bounds.min), tv(bounds.max))),
      );
    }
    expect(hits).toBeGreaterThan(5);
    expect(overlap).toBeGreaterThan(20);
  });

  it("transforms all corners exactly for affine box-preserving maps and encloses shears", () => {
    const original = new OBB(
      v(2, -3, 1),
      v(1, 0.5, 2),
      new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(0.7)),
    );
    const rigid = new Matrix4().makeRotationX(0.8);
    rigid.elements[12] = 3;
    rigid.elements[13] = 1;
    const exact = original.clone().applyMatrix4(rigid);
    expect(
      exact.center.equalsApprox(original.center.clone().applyMatrix4(rigid)),
    ).toBe(true);
    expect(exact.halfSize.equalsApprox(original.halfSize)).toBe(true);
    const shear = new Matrix4().makeScale(-3, 2, 0.5);
    shear.elements[4] = 1.2;
    for (const m of [
      rigid,
      shear,
      new Matrix4().makeScale(0, 1, 0),
      new Matrix4().makeScale(0, 0, 0),
      new Matrix4().makeScale(0, 0, 1),
    ]) {
      const b = original.clone().applyMatrix4(m);
      const [x, y, z] = [0, 1, 2].map((i) =>
        v().setFromMatrix3Column(b.rotation, i),
      );
      expect(x.length()).toBeCloseTo(1);
      expect(y.length()).toBeCloseTo(1);
      expect(z.length()).toBeCloseTo(1);
      expect(x.dot(y)).toBeCloseTo(0);
      expect(y.dot(z)).toBeCloseTo(0);
      for (const p of corners(original)) {
        p.applyMatrix4(m);
        expect(b.clampPoint(p, v()).distanceTo(p)).toBeLessThan(1e-12);
      }
    }
    const identityBox = new OBB(v(1), v(1, 2, 3));
    const a = identityBox
      .clone()
      .applyMatrix4(new Matrix4().makeScale(-2, 3, 4));
    expect(a.center.equals(v(-2))).toBe(true);
    expect(a.halfSize.equals(v(2, 6, 12))).toBe(true);
  });

  it("uses native plane constants, includes boundary touches and preserves empties", () => {
    const box = new OBB().fromBox3(new Box3(v(2, -1, -1), v(4, 1, 1)));
    expect(box.getSize(v()).equals(v(2, 2, 2))).toBe(true);
    expect(new OBB().copy(box).equals(box)).toBe(true);
    const other = box.clone();
    other.center.x += 0.5;
    expect(other.equals(box)).toBe(false);
    expect(box.intersectsPlane({ normal: v(2), constant: -8 })).toBe(true);
    expect(box.intersectsPlane({ normal: v(2), constant: -8.1 })).toBe(false);
    expect(box.intersectsOBB(new OBB(v(5), v(1, 1, 1)))).toBe(true);
    expect(box.intersectsOBB(new OBB(v(5.001), v(1, 1, 1)))).toBe(false);
    const ray = new Ray(v(3), v(2));
    expect(box.rayParameter(ray.origin, ray.direction)).toBe(0);
    expect(box.intersectRay(ray, v())?.equals(v(4))).toBe(true);
    const empty = new OBB().fromBox3(new Box3()).applyMatrix4(new Matrix4());
    expect(empty.intersectsPlane({ normal: v(1), constant: 0 })).toBe(false);
    expect(empty.intersectsOBB(box)).toBe(false);
    expect(box.intersectsOBB(empty)).toBe(false);
    expect(empty.intersectsSphere({ center: v(), radius: 1 })).toBe(false);
    expect(box.intersectsSphere({ center: v(), radius: -1 })).toBe(false);
    expect(empty.getSize(v()).lengthSq()).toBe(0);
    expect(empty.getBoundingBox(new Box3()).isEmpty()).toBe(true);
  });
});
