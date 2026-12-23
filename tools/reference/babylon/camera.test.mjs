import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitRig } from "../../../packages/motion/dist/index.js";
import { Vector3 } from "../../../packages/math/dist/index.js";
import { PerspectiveCamera } from "../../../packages/scene/dist/index.js";
import { recorded } from "../recorded.mjs";

const reference = recorded(import.meta.url);

function compareVector(actual, expected, context) {
  for (const axis of ["x", "y", "z"]) {
    assert.ok(
      Math.abs(actual[axis] - expected[axis]) < 1e-6,
      `${context}.${axis}: expected ${expected[axis]}, got ${actual[axis]}`,
    );
  }
}

test("OrbitRig placement and aim match 20 recorded right-handed ArcRotateCamera poses", () => {
  const poses = reference("poses");
  assert.equal(poses.length, 20);
  const eye = new PerspectiveCamera();
  const target = new Vector3(1, 2, 3);
  for (const { alpha, beta, position, forward } of poses) {
    // Babylon measures from +X and +Y. OrbitRig uses +Z and the horizontal plane.
    const rig = new OrbitRig({
      target,
      distance: 4,
      yaw: Math.PI / 2 - alpha,
      pitch: Math.PI / 2 - beta,
    });
    const context = `alpha=${alpha} beta=${beta}`;
    assert.ok(rig.apply(eye), context);
    eye.lookAt(target);
    compareVector(
      eye.position,
      new Vector3(...position),
      `${context} position`,
    );
    compareVector(
      eye.getWorldDirection(new Vector3()),
      new Vector3(...forward),
      `${context} forward`,
    );
  }
});
