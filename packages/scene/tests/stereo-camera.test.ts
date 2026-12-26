import { Matrix4, Vector3 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import {
  Group,
  copyCameraProjection,
  PerspectiveCamera,
  StereoCamera,
  type Camera,
} from "../src/index.js";

function project(eye: Camera, x: number, y: number, z: number) {
  return new Vector3(x, y, z)
    .applyMatrix4(eye.viewMatrix)
    .applyProjection(eye.projectionMatrix);
}

describe("StereoCamera", () => {
  it("retains the source hierarchy and crosses zero disparity at convergence", () => {
    const source = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 2,
    });
    const parent = new Group();
    parent.transform.position.set(1, 2, 3);
    parent.transform.rotation.setFromAxisAngle(
      new Vector3(0, 0, 1),
      Math.PI / 2,
    );
    parent.add(source);
    const rig = new StereoCamera({ eyeSeparation: 2, convergence: 4 });
    rig.update(source);
    expect(rig.left.transform.worldMatrix.elements[13]).toBeCloseTo(1);
    expect(rig.right.transform.worldMatrix.elements[13]).toBeCloseTo(3);
    for (const eye of [rig.left, rig.right]) {
      expect(eye.parent).toBeNull();
      expect(project(eye, 1, 2, -1).x).toBeCloseTo(0);
      expect(project(eye, 1, 3, -1).x).toBeCloseTo(0.25);
    }
    expect(project(rig.left, 1, 2, 1).x).toBeCloseTo(0.25);
    expect(project(rig.right, 1, 2, 1).x).toBeCloseTo(-0.25);
    expect(project(rig.left, 1, 2, -5).x).toBeCloseTo(-0.125);
    const previous = rig.left;
    parent.transform.position.set(5, 2, 3);
    rig.update(source);
    expect(rig.left).toBe(previous);
    expect(rig.left.transform.worldMatrix.elements[12]).toBeCloseTo(5);
    expect(source.parent).toBe(parent);
  });
  it("honors cameras that exclude inherited scale when measuring the eye baseline", () => {
    const source = new PerspectiveCamera();
    const parent = new Group();
    parent.transform.scale.set(3, 4, 5);
    parent.add(source);
    const rig = new StereoCamera({ eyeSeparation: 2 });
    rig.update(source);
    expect(rig.right.transform.worldMatrix.elements[12]).toBeCloseTo(3);
    source.ignoreViewScale = true;
    rig.update(source);
    expect(rig.right.transform.worldMatrix.elements[12]).toBeCloseTo(1);
  });
  it("inherits image tiles, masks and infinite clipping in all depth conventions", () => {
    const source = new PerspectiveCamera({ near: 0.5, far: Infinity });
    source.setViewOffset(200, 100, 20, 0, 100, 100);
    const rig = new StereoCamera({ aspect: 1, convergence: Infinity });
    for (const range of [
      "zero-to-one",
      "negative-one-to-one",
      "reversed-zero-to-one",
    ] as const) {
      rig.update(source, range);
      for (const eye of [rig.left, rig.right]) {
        expect(
          eye.projectionMatrix.equalsApprox(
            copyCameraProjection(source, new Matrix4(), range),
          ),
        ).toBe(true);
        expect(eye.projectionDepthRange).toBe(range);
        expect(eye.layers).toBe(source.layers);
        expect(
          eye.projectionMatrix.clone().multiply(eye.inverseProjectionMatrix)
            .elements[0],
        ).toBeCloseTo(1);
      }
    }
  });
  it("permits coincident eyes and rejects invalid rig settings before updating", () => {
    const source = new PerspectiveCamera();
    const rig = new StereoCamera();
    rig.eyeSeparation = 0;
    rig.update(source);
    expect(rig.left.viewMatrix.equalsApprox(rig.right.viewMatrix)).toBe(true);
    for (const options of [
      { eyeSeparation: -1 },
      { eyeSeparation: Infinity },
      { aspect: 0 },
      { aspect: Infinity },
      { convergence: NaN },
    ]) {
      expect(() => new StereoCamera(options).update(source)).toThrow(
        RangeError,
      );
    }
  });
});
