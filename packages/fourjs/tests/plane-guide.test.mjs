import { expect, it } from "vitest";
import * as THREE from "three";
import { Plane, Vector3 } from "@fourjs/math";
import { resolveWorldTransform } from "@fourjs/scene";
import { PlaneGuide } from "../src/plane-guide.js";

it("matches r187 PlaneHelper outline and face after edits to the plane and side length", () => {
  const plane = new Plane(),
    reference = new THREE.PlaneHelper(new THREE.Plane());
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
    reference.plane.normal.set(x, y, z).normalize();
    reference.plane.constant = d;
    reference.size = size;
    reference.updateMatrixWorld(true);
    for (const [native, upstream, line] of [
      [guide, reference, true],
      [guide.face, reference.children[0], false],
    ]) {
      const attr = upstream.geometry.attributes.position;
      const indices = line
        ? Array.from({ length: attr.count - 1 }, (_, i) => [i, i + 1]).flat()
        : Array.from({ length: attr.count }, (_, i) => i);
      expect(native.geometry.indices.length).toBe(indices.length);
      indices.forEach((sourceIndex, i) => {
        const p = new THREE.Vector3()
          .fromBufferAttribute(attr, sourceIndex)
          .applyMatrix4(upstream.matrixWorld);
        const q = new Vector3()
          .fromArray(native.geometry.positions, native.geometry.indices[i] * 3)
          .applyMatrix4(resolveWorldTransform(native));
        for (const axis of ["x", "y", "z"])
          expect(q[axis]).toBeCloseTo(p[axis], 8);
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
  reference.dispose();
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
