import { Vector3 } from "@fourjs/math";
import { it, expect } from "vitest";
import { Camera, copyCamera, ObliqueCamera } from "../src/index.js";

it("applies depth-dependent shear and preserves it across copy and rebuild", () => {
  const c = new ObliqueCamera({ near: 1, far: 3, shearX: 0.25, shearY: -0.5 });
  for (const range of [
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ] as const) {
    c.updateProjectionMatrix(range);
    const v = new Vector3(0, 0, -2).applyMatrix4(c.projectionMatrix);
    expect(v.x).toBeCloseTo(0.5);
    expect(v.y).toBeCloseTo(-1);
    v.applyMatrix4(c.inverseProjectionMatrix);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(-2);
    const clone = copyCamera(c);
    clone.updateProjectionMatrix();
    expect(clone.shearX).toBe(0.25);
    expect(clone.projectionMatrix.elements).toEqual(
      c.projectionMatrix.elements,
    );
  }
  expect(() => new ObliqueCamera({ shearX: NaN })).toThrow(RangeError);
});

it("accepts a user lens through the §47 Camera contract", () => {
  class ZoomLens extends Camera {
    override updateProjectionMatrix() {
      this.projectionMatrix.elements[0] = 2;
      this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
    }
  }
  const lens = new ZoomLens();
  lens.updateProjectionMatrix();
  expect(lens.inverseProjectionMatrix.elements[0]).toBe(0.5);
});
