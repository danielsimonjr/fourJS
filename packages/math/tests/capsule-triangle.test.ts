import { describe, expect, it } from "vitest";
import {
  Capsule,
  Triangle,
  Vector3,
  CapsuleTriangleContact,
  capsuleTriangleContact,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const face = new Triangle(v(-2, -2), v(2, -2), v(0, 2));
/** Distance outside the triangle's plane or edges, zero for a point on it. */
function outside(tri: Triangle, point: Vector3) {
  const normal = tri.getNormal(v());
  const corners = [tri.a, tri.b, tri.c];
  return Math.max(
    Math.abs(point.clone().sub(tri.a).dot(normal)),
    ...corners.map((corner, i) => {
      const edge = corners[(i + 1) % 3].clone().sub(corner).normalize();
      return -edge.cross(point.clone().sub(corner)).dot(normal);
    }),
  );
}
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
    const r187 = recording.inOrder("independently minimized point-to-triangle");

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
      const expected = r187("expected");
      expect(capsuleTriangleContact(cap, tri, out)).toBe(out);
      expect(20 - out.depth).toBeCloseTo(expected, 8);
      expect(out.pointOnAxis.distanceTo(out.pointOnTriangle)).toBeCloseTo(
        expected,
        8,
      );
      expect(outside(tri, out.pointOnTriangle)).toBeLessThan(1e-7);
      expect(
        cap.axis
          .closestPointToPoint(out.pointOnAxis, true, v())
          .distanceTo(out.pointOnAxis),
      ).toBeLessThan(1e-7);
    }
  });
});
