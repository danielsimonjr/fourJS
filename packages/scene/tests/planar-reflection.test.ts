import { expect, it } from "vitest";
import { Plane, Vector3, Vector4 } from "@fourjs/math";
import {
  Camera,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  PlanarReflectionCamera,
  PlanarRefractionCamera,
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

it("retains the original pose, asymmetric lens and opposite half-space with an inclined boundary", () => {
  const c = new PlanarRefractionCamera(),
    parent = new Group();
  parent.position.set(1, 2, 3);
  parent.add(c);
  for (const camera of [
    new PerspectiveCamera({ aspect: 1, far: Infinity }),
    new OrthographicCamera({
      left: -2,
      right: 3,
      top: 4,
      bottom: -1,
      far: 100,
    }),
  ]) {
    camera.position.set(0, 0, 4);
    camera.setViewOffset(120, 80, 10, 5, 90, 60);
    camera.updateViewMatrix();
    for (const range of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ] as const) {
      expect(c.update(camera, new Plane(new Vector3(0, 1, 1), -1), range)).toBe(
        true,
      );
      expect(c.viewMatrix.elements).toEqual(camera.viewMatrix.elements);
      const a = clip(camera, 0.2, 0.3, 0.7),
        b = clip(c, 0.2, 0.3, 0.7);
      expect(b.x / b.w).toBeCloseTo(a.x / a.w, 10);
      expect(b.y / b.w).toBeCloseTo(a.y / a.w, 10);
      const near =
          range === "negative-one-to-one"
            ? -1
            : range === "zero-to-one"
              ? 0
              : 1,
        orientation = range === "reversed-zero-to-one" ? -1 : 1;
      expect(b.z / b.w).toBeCloseTo(near, 10);
      for (const z of [-1, 2]) {
        const p = clip(c, 0, 0.3, z);
        expect(Math.sign(orientation * (p.z / p.w - near))).toBe(
          z < 0 ? 1 : -1,
        );
      }
    }
  }
  const camera = new PerspectiveCamera({ far: 10 });
  camera.position.z = 4;
  const saved = c.projectionMatrix.clone();
  expect(c.update(camera, new Plane(new Vector3(0, 0, 1), -4))).toBe(false);
  expect(c.update(camera, new Plane(new Vector3(0, 0, 1), 100))).toBe(false);
  expect(c.projectionMatrix.elements).toEqual(saved.elements);
});

it("keeps both captures intact for an edge-on orthographic clip plane", () => {
  const source = new OrthographicCamera();
  for (const capture of [
    new PlanarReflectionCamera(),
    new PlanarRefractionCamera(),
  ]) {
    source.position.set(0, 0, 4);
    expect(
      capture.update(source, new Plane(new Vector3(0, 0, 1), 0), "zero-to-one"),
    ).toBe(true);
    const view = capture.viewMatrix.clone();
    const projection = capture.projectionMatrix.clone();
    const inverse = capture.inverseProjectionMatrix.clone();
    source.position.y = 3;
    // The plane cuts the viewing box but runs parallel to every viewing ray.
    expect(
      capture.update(
        source,
        new Plane(new Vector3(1, 0, 0), -0.5),
        "reversed-zero-to-one",
      ),
    ).toBe(false);
    expect(capture.projectionDepthRange).toBe("zero-to-one");
    expect(capture.viewMatrix.elements).toEqual(view.elements);
    expect(capture.projectionMatrix.elements).toEqual(projection.elements);
    expect(capture.inverseProjectionMatrix.elements).toEqual(inverse.elements);
    capture.updateProjectionMatrix();
    expect(capture.projectionMatrix.elements).toEqual(projection.elements);
  }
});
