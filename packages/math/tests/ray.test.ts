import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Matrix4, Ray, Vector3, rayBoxParameter } from "../src/index.js";

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const oracleVector = (p: Vector3) => new THREE.Vector3(p.x, p.y, p.z);
function check(actual: Vector3 | null, expected: THREE.Vector3 | null) {
  if (!expected) {
    expect(actual).toBeNull();
    return;
  }
  expect(actual?.x).toBeCloseTo(expected.x, 9);
  expect(actual?.y).toBeCloseTo(expected.y, 9);
  expect(actual?.z).toBeCloseTo(expected.z, 9);
}

describe("forward Ray spatial queries", () => {
  it("retains direction scale across affine transforms and supports caller-owned storage", () => {
    const ray = new Ray().lookAt(v(0, 0, 8)).recast(3);
    expect(ray.origin.equals(v(0, 0, 3))).toBe(true);
    expect(ray.clone().equals(ray)).toBe(true);
    const before = ray.at(4, v());
    const m = new Matrix4();
    m.elements[10] = 2;
    m.elements[12] = 3;
    ray.applyMatrix4(m);
    expect(ray.direction.equals(v(0, 0, 2))).toBe(true);
    expect(ray.at(4, v()).equals(before.applyMatrix4(m))).toBe(true);
    const copy = new Ray().copy(ray);
    expect(copy.direction).not.toBe(ray.direction);
    expect(copy.at(2, copy.direction).equals(v(3, 0, 10))).toBe(true);
    ray.set(ray.direction, ray.origin);
    expect(ray.origin.equals(v(0, 0, 2))).toBe(true);
    expect(ray.direction.equals(v(3, 0, 6))).toBe(true);
    expect(copy.equals(ray)).toBe(false);
  });

  it("separates first surface crossings from occupied picking volume, including empty slabs", () => {
    const box = { min: v(-1, -1, -1), max: v(1, 1, 1) };
    const ray = new Ray(v(), v(2)),
      target = v();
    expect(ray.intersectBox(box, target)).toBe(target);
    expect(target.equals(v(1))).toBe(true);
    expect(rayBoxParameter(ray.origin, ray.direction, box.min, box.max)).toBe(
      0,
    );
    ray.direction.set(-2, 0, 0);
    ray.origin.set(3, 1, 0);
    expect(ray.intersectBox(box, target)?.equals(v(1, 1))).toBe(true);
    ray.origin.y = 2;
    expect(ray.intersectBox(box, target)).toBe(null);
    expect(target.equals(v(1, 1))).toBe(true);
    ray.origin.set(0, 0, 0);
    ray.direction.set(0, 0, 0);
    expect(ray.intersectsBox(box)).toBe(true);
    expect(ray.intersectBox(box, target)).toBe(null);
    expect(ray.intersectsBox({ min: box.max, max: box.min })).toBe(false);
    expect(ray.intersectsSphere({ center: v(), radius: 1 })).toBe(true);
    expect(ray.intersectSphere({ center: v(), radius: 1 }, target)).toBe(null);
    expect(ray.closestPointToPoint(v(1), target).equals(ray.origin)).toBe(true);
    expect(ray.distanceSqToSegment(v(2, 3), v(2, -3))).toBe(4);
    expect(ray.distanceSqToSegment(v(3, 4), v(3, 4))).toBe(25);
    ray.direction.set(1, 0, 0);
    expect(ray.distanceSqToSegment(v(3, 4), v(3, 4))).toBe(16);
    expect(ray.distanceSqToSegment(v(3, 4), v(9, 4))).toBe(16);
    expect(ray.intersectSphere({ center: v(), radius: -1 }, target)).toBe(null);
    expect(ray.intersectsSphere({ center: v(), radius: -1 })).toBe(false);
    const tangent = { center: v(3, 1), radius: 1 };
    expect(ray.intersectSphere(tangent, target)?.equals(v(3))).toBe(true);
    const plane = { normal: v(0, 4), constant: 0 };
    expect(ray.distanceToPlane(plane)).toBe(0);
    ray.origin.y = 1;
    expect(ray.intersectPlane(plane, target)).toBe(null);
    ray.direction.y = 2;
    expect(ray.intersectsPlane(plane)).toBe(false);
    ray.direction.y = -2;
    expect(ray.distanceToPlane(plane)).toBe(0.5);
  });

  it("agrees with normalized Three.js rays under direction rescaling", () => {
    const box = { min: v(-2, -1, -3), max: v(1, 2, 1) },
      sphere = { center: v(-1, 0, -1), radius: 2 },
      plane = { normal: v(0, 1, 0), constant: 0.5 };
    const tb = new THREE.Box3(oracleVector(box.min), oracleVector(box.max));
    const ts = new THREE.Sphere(oracleVector(sphere.center), sphere.radius);
    const tp = new THREE.Plane(oracleVector(plane.normal), plane.constant);
    const a = v(-2, -1, 0),
      b = v(2, -1, 0),
      c = v(0, 2, 0);
    const ta = oracleVector(a),
      tbVertex = oracleVector(b),
      tc = oracleVector(c);
    const out = v(),
      expected = new THREE.Vector3();
    let seed = 123;
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32) * 8 - 4;
    };
    const randomPoint = () => v(sample(), sample(), sample());
    for (let i = 0; i < 160; i++) {
      const origin = randomPoint(),
        direction = randomPoint().multiplyScalar(i % 2 ? 0.02 : 8);
      const ray = new Ray(origin, direction);
      const tr = new THREE.Ray(
        oracleVector(origin),
        oracleVector(direction).normalize(),
      );
      check(ray.intersectBox(box, out), tr.intersectBox(tb, expected));
      expect(ray.intersectsBox(box)).toBe(tr.intersectsBox(tb));
      check(ray.intersectSphere(sphere, out), tr.intersectSphere(ts, expected));
      expect(ray.intersectsSphere(sphere)).toBe(tr.intersectsSphere(ts));
      check(ray.intersectPlane(plane, out), tr.intersectPlane(tp, expected));
      check(
        ray.intersectTriangle(a, b, c, i % 2 === 0, out),
        tr.intersectTriangle(ta, tbVertex, tc, i % 2 === 0, expected),
      );
      const point = randomPoint(),
        end = randomPoint();
      check(
        ray.closestPointToPoint(point, out),
        tr.closestPointToPoint(oracleVector(point), expected),
      );
      expect(ray.distanceToPoint(point)).toBeCloseTo(
        tr.distanceToPoint(oracleVector(point)),
        10,
      );
      const nativeRay = v(),
        nativeSegment = v(),
        threeRay = new THREE.Vector3(),
        threeSegment = new THREE.Vector3();
      expect(
        ray.distanceSqToSegment(point, end, nativeRay, nativeSegment),
      ).toBeCloseTo(
        tr.distanceSqToSegment(
          oracleVector(point),
          oracleVector(end),
          threeRay,
          threeSegment,
        ),
        9,
      );
      check(nativeRay, threeRay);
      check(nativeSegment, threeSegment);
    }
    expect(new Ray().intersectTriangle(a, a, c, false, out)).toBeNull();
  });
});
