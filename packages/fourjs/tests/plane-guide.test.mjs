import { expect, it } from "vitest";
import { Plane, Vector3 } from "@fourjs/math";
import { resolveWorldTransform } from "@fourjs/scene";
import { PlaneGuide } from "../src/plane-guide.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 PlaneHelper outline and face after edits to the plane and side length", () => {
  const plane = new Plane();
  const guide = new PlaneGuide(plane);
  for (const [x, y, z, d, size] of [
    [0, 0, 1, 2, 4],
    [2, 3, -5, -6, 7],
    [0, -1, 0, 0, 0],
  ]) {
    plane.normal.set(x, y, z).normalize();
    plane.constant = d;
    guide.size = size;
    guide.update();
    // World positions of the r187 line segments and face corners in draw order.
    const { outline, face } = reference(
      `plane ${x},${y},${z},${d} size ${size}`,
    );
    for (const [native, points] of [
      [guide, outline],
      [guide.face, face],
    ]) {
      expect(native.geometry.indices.length).toBe(points.length);
      points.forEach((p, i) => {
        const q = new Vector3()
          .fromArray(native.geometry.positions, native.geometry.indices[i] * 3)
          .applyMatrix4(resolveWorldTransform(native));
        for (const [k, axis] of ["x", "y", "z"].entries())
          expect(q[axis]).toBeCloseTo(p[k], 8);
      });
    }
  }
  expect(guide.face.material.transparent).toBe(true);
  expect(guide.face.material.depthWrite).toBe(false);
  guide.dispose();
  for (const mesh of [guide, guide.face]) {
    expect(mesh.geometry.disposed).toBe(true);
    expect(mesh.material.disposed).toBe(true);
  }
});

it("preserves non-unit plane equations and validates edits before changing placement", () => {
  const plane = new Plane(new Vector3(0, 0, 4), -8);
  const guide = new PlaneGuide(plane);
  expect(guide.position.z).toBe(2);
  plane.normal.set(0, 0, 0);
  expect(() => guide.update()).toThrow(RangeError);
  expect(guide.position.z).toBe(2);
  plane.normal.set(0, 0, 1);
  guide.size = -1;
  expect(() => guide.update()).toThrow(RangeError);
  guide.dispose();
});

it("keeps the outline and face of a horizontal guide on the plane for either normal direction", () => {
  const plane = new Plane(new Vector3(0, 1, 0), -2);
  const guide = new PlaneGuide(plane, 100);
  try {
    for (const y of [1, -2]) {
      plane.normal.y = y;
      guide.update();
      for (const mesh of [guide, guide.face]) {
        const matrix = resolveWorldTransform(mesh);
        for (const index of mesh.geometry.indices) {
          const point = new Vector3()
            .fromArray(mesh.geometry.positions, 3 * index)
            .applyMatrix4(matrix);
          expect(plane.normal.dot(point) + plane.constant).toBeCloseTo(0, 10);
        }
        const normal = new Vector3(0, 0, 1)
          .transformDirection(matrix)
          .normalize();
        expect(normal.y).toBeCloseTo(Math.sign(y), 10);
      }
    }
  } finally {
    guide.dispose();
  }
});
