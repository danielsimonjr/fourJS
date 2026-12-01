import { expect, it } from "vitest";
import * as THREE from "three";
import { Vector3 } from "@fourjs/math";
import { resolveWorldTransform } from "@fourjs/scene";
import { ArrowGuide } from "../src/arrow-guide.js";

it("matches r187 default direction, tip, base, shaft and cone width after direction and length edits", () => {
  const guide = new ArrowGuide(),
    ref = new THREE.ArrowHelper();
  for (const options of [
    undefined,
    [[1, -2, 4], 6, undefined, undefined],
    [[0, -1, 0], 2, 0.7, 0.3],
  ]) {
    if (options) {
      const [direction, length, headLength, width] = options;
      guide
        .setDirection(new Vector3(...direction))
        .setLength(length, headLength, width);
      ref.setDirection(new THREE.Vector3(...direction).normalize());
      ref.setLength(length, headLength, width);
    }
    ref.updateMatrixWorld(true);
    for (const [nativePart, localY, refPart, refY] of [
      [guide.shaft, 0, ref.line, 0],
      [guide.shaft, 1, ref.line, 1],
      [guide.head, 0.5, ref.cone, 0],
      [guide.head, -0.5, ref.cone, -1],
    ]) {
      const p = new Vector3(0, localY, 0).applyMatrix4(
        resolveWorldTransform(nativePart),
      );
      const q = new THREE.Vector3(0, refY, 0).applyMatrix4(refPart.matrixWorld);
      for (const axis of ["x", "y", "z"])
        expect(p[axis]).toBeCloseTo(q[axis], 7);
    }
    expect(guide.head.scale.x).toBeCloseTo(ref.cone.scale.x);
    const positions = guide.head.geometry.positions,
      baseCorners = new Set();
    for (let i = 0; i < positions.length; i += 3)
      if (
        positions[i + 1] < 0 &&
        Math.hypot(positions[i], positions[i + 2]) > 0.4
      )
        baseCorners.add(
          Math.round(positions[i] * 1e5) +
            "," +
            Math.round(positions[i + 2] * 1e5),
        );
    expect(baseCorners.size).toBe(ref.cone.geometry.parameters.radialSegments);
  }
  guide.dispose();
  ref.dispose();
});
