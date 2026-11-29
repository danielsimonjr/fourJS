import * as T from "three";
import { describe, expect, it } from "vitest";
import {
  Capsule,
  Triangle,
  Vector3,
  CapsuleTriangleContact,
  capsuleTriangleContact,
} from "../src/index.js";
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const ref = (p: Vector3) => new T.Vector3(p.x, p.y, p.z);
const face = new Triangle(v(-2, -2), v(2, -2), v(0, 2));
describe("capsule to triangle witnesses", () => {
  it("measures closed face, edge and point contact and ignores winding for overlap", () => {
    const out = new CapsuleTriangleContact(),
      capsule = new Capsule(v(0, 0, 0.25), v(0, 0, 2), 0.5);
    expect(capsuleTriangleContact(capsule, face, out)).toBe(out);
    expect(out.pointOnTriangle.equals(v())).toBe(true);
    expect(out.depth).toBe(0.25);
    const saved = new CapsuleTriangleContact().copy(out);
    expect(saved.pointOnAxis).not.toBe(out.pointOnAxis);
    expect(saved.pointOnTriangle.equals(out.pointOnTriangle)).toBe(true);
    expect(saved.normal.equals(out.normal)).toBe(true);
    expect(saved.depth).toBe(out.depth);
    expect(out.normal.equals(v(0, 0, 1))).toBe(true);
    capsule.set(v(0, 0, -1), v(0, 0, 1), 0.25);
    expect(capsuleTriangleContact(capsule, face, out)?.depth).toBe(0.25);
    capsule.set(v(0, 0, -3), v(0, 0, 1), 0);
    expect(
      capsuleTriangleContact(capsule, face, out)?.normal.equals(v(0, 0, -1)),
    ).toBe(true);
    capsule.set(v(0, -3.5, 0.5), v(0, -0.5, 0.5), 0.5);
    expect(capsuleTriangleContact(capsule, face, out)?.depth).toBe(0);
    const pointFace = new Triangle(v(), v(), v());
    capsule.set(v(1, 0, 0), v(1, 0, 0), 1);
    expect(capsuleTriangleContact(capsule, pointFace, out)?.depth).toBe(0);
    const collapsed = new Triangle(v(-1), v(1), v(0));
    capsule.set(v(0, -1, 0.1), v(0, 1, 0.1), 0.2);
    expect(capsuleTriangleContact(capsule, collapsed, out)?.depth).toBeCloseTo(
      0.1,
    );
    capsule.set(v(), v(), 0);
    expect(
      capsuleTriangleContact(capsule, pointFace, out)?.normal.lengthSq(),
    ).toBe(0);
    capsule.radius = -1;
    expect(capsuleTriangleContact(capsule, face, out)).toBeNull();
    capsule.set(v(20), v(21), 0.5);
    expect(capsuleTriangleContact(capsule, face, out)).toBeNull();
    expect(out.depth).toBe(0);
  });
  it("matches independently minimized r187 point-to-triangle distance", () => {
    let seed = 18712;
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32) * 6 - 3;
    };
    const random = () => v(sample(), sample(), sample());
    const out = new CapsuleTriangleContact();
    for (let i = 0; i < 200; i++) {
      const tri = new Triangle(random(), random(), random()),
        cap = new Capsule(random(), random(), 20);
      const ttri = new T.Triangle(ref(tri.a), ref(tri.b), ref(tri.c)),
        p = ref(cap.axis.start),
        q = ref(cap.axis.end),
        s = new T.Vector3(),
        w = new T.Vector3();
      const distance = (t: number) => {
        s.lerpVectors(p, q, t);
        return ttri.closestPointToPoint(s, w).distanceTo(s);
      };
      let a = 0,
        b = 1;
      for (let pass = 0; pass < 90; pass++) {
        const l = (2 * a + b) / 3,
          r = (a + 2 * b) / 3;
        if (distance(l) < distance(r)) b = r;
        else a = l;
      }
      const expected = Math.min(
        distance(0),
        distance(1),
        distance((a + b) / 2),
      );
      expect(capsuleTriangleContact(cap, tri, out)).toBe(out);
      expect(20 - out.depth).toBeCloseTo(expected, 8);
      expect(out.pointOnAxis.distanceTo(out.pointOnTriangle)).toBeCloseTo(
        expected,
        8,
      );
      expect(
        ttri
          .closestPointToPoint(ref(out.pointOnTriangle), w)
          .distanceTo(ref(out.pointOnTriangle)),
      ).toBeLessThan(1e-7);
      expect(
        cap.axis
          .closestPointToPoint(out.pointOnAxis, true, v())
          .distanceTo(out.pointOnAxis),
      ).toBeLessThan(1e-7);
    }
  });
});
