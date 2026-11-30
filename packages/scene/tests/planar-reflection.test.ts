import { expect, it } from "vitest";
import { Plane, Vector3, Vector4 } from "@fourjs/math";
import {
  Camera,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  PlanarReflectionCamera,
} from "../src/index.js";
const clip = (c: Camera, x: number, y: number, z: number) =>
  new Vector4(x, y, z, 1)
    .applyMatrix4(c.viewMatrix)
    .applyMatrix4(c.projectionMatrix);
it("reflects the eye and clips precisely at the plane for all depth conventions and lens types", () => {
  for (const source of [
    new PerspectiveCamera({ fieldOfView: 1, aspect: 1, near: 0.1, far: 100 }),
    new OrthographicCamera({
      left: -2,
      right: 3,
      top: 2,
      bottom: -1,
      near: 0.1,
      far: 100,
    }),
  ]) {
    const guide = new PlanarReflectionCamera(),
      holder = new Group();
    holder.transform.position.set(1, 2, 0);
    holder.add(guide);
    source.transform.position.set(0, 0, 4);
    source.updateViewMatrix();
    for (const range of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ] as const) {
      expect(
        guide.update(source, new Plane(new Vector3(0, 0, 2), 0), range),
      ).toBe(true);
      const a = clip(source, 0.4, 0.2, 0),
        b = clip(guide, 0.4, 0.2, 0),
        near =
          range === "zero-to-one"
            ? 0
            : range === "reversed-zero-to-one"
              ? 1
              : -1;
      expect(b.x / b.w).toBeCloseTo(-a.x / a.w, 10);
      expect(b.y / b.w).toBeCloseTo(a.y / a.w, 10);
      expect(b.z / b.w).toBeCloseTo(near, 10);
      const front = clip(guide, 0, 0, 1),
        behind = clip(guide, 0, 0, -1);
      const direction = range === "reversed-zero-to-one" ? -1 : 1;
      expect(direction * (front.z / front.w - near)).toBeGreaterThan(0);
      expect(direction * (behind.z / behind.w - near)).toBeLessThan(0);
    }
  }
});
it("works on an inclined mirror and preserves the last capture when the eye lies on it", () => {
  const s = new PerspectiveCamera({
      fieldOfView: 1,
      aspect: 1,
      near: 0.1,
      far: Infinity,
    }),
    r = new PlanarReflectionCamera();
  s.transform.position.set(0, 0, 4);
  expect(r.update(s, new Plane(new Vector3(0, 1, 1), -1))).toBe(true);
  const v = clip(r, 0.5, 0.6, 0.4);
  expect(v.z / v.w).toBeCloseTo(-1);
  const before = r.projectionMatrix.clone();
  s.transform.position.set(0, 0, 1);
  expect(r.update(s, new Plane(new Vector3(0, 1, 1), -1))).toBe(false);
  expect(r.projectionMatrix.elements).toEqual(before.elements);
  expect(() => r.update(s, new Plane(new Vector3(), 1))).toThrow(RangeError);
  expect(() => r.update(r, new Plane())).toThrow(RangeError);
});
