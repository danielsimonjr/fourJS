import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NullEngine,
  Scene,
  ArcRotateCamera,
  Vector3 as BabylonVector3,
} from "@babylonjs/core";
import { OrbitRig } from "../packages/motion/dist/index.js";
import { Vector3 } from "../packages/math/dist/index.js";
import { PerspectiveCamera } from "../packages/scene/dist/index.js";

function compareVector(actual, expected, context) {
  for (const axis of ["x", "y", "z"]) {
    assert.ok(
      Math.abs(actual[axis] - expected[axis]) < 1e-6,
      `${context}.${axis}: expected ${expected[axis]}, got ${actual[axis]}`,
    );
  }
}

test("OrbitRig placement and aim match 20 right-handed Babylon ArcRotateCamera poses", (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const arc = new ArcRotateCamera(
    "a",
    1,
    1,
    4,
    new BabylonVector3(1, 2, 3),
    scene,
  );
  const eye = new PerspectiveCamera();
  const target = new Vector3(1, 2, 3);
  for (const alpha of [-1, 0, Math.PI / 3, Math.PI, 5]) {
    for (const beta of [0.2, Math.PI / 6, Math.PI / 2, 2.9]) {
      arc.alpha = alpha;
      arc.beta = beta;
      arc.getViewMatrix(true);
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
      compareVector(eye.position, arc.position, `${context} position`);
      compareVector(
        eye.getWorldDirection(new Vector3()),
        arc.getForwardRay().direction,
        `${context} forward`,
      );
    }
  }
});
