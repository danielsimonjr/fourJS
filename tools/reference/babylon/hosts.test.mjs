import assert from "node:assert/strict";
import { test } from "node:test";
import { SpatialAudioPlugin } from "../../../packages/fourjs/dist/scene-audio.js";
import { startWebXRPresentation } from "../../../packages/fourjs/dist/webxr.js";
import {
  Group,
  Scene as FourScene,
} from "../../../packages/scene/dist/index.js";
import { Vector3 } from "../../../packages/math/dist/index.js";
import { recorded } from "../recorded.mjs";

const reference = recorded(import.meta.url);

test("right-handed Web Audio listener for rotations around all three axes", () => {
  const listener = {};
  for (const key of ["position", "forward", "up"])
    for (const axis of "XYZ") listener[key + axis] = { value: 0 };
  const node = new Group(),
    plugin = new SpatialAudioPlugin(node, listener);
  const poses = reference("listener poses");
  assert.equal(poses.length, 12);
  for (const { axis, angle, position, orientation } of poses) {
    node.position.set(...axis);
    node.transform.rotation.setFromAxisAngle(new Vector3(...axis), angle);
    plugin.update();
    const read = (key) =>
      Array.from("XYZ", (axis) => listener[key + axis].value);
    assert.deepEqual(read("position"), position);
    [...read("forward"), ...read("up")].forEach((v, i) =>
      assert(Math.abs(v - orientation[i]) < 1e-6),
    );
  }
});

test("offline distance gain against recorded non-panning attenuation", () => {
  for (const distanceModel of ["linear", "inverse", "exponential"]) {
    const gains = reference(`${distanceModel} gains`);
    let i = 0;
    for (const refDistance of [0, 1, 4])
      for (const maxDistance of [1, 20])
        for (const rolloffFactor of [0, 0.25, 1, 2])
          for (const distance of [0, 0.5, 1, 3, 10, 20, 100])
            assert(
              Math.abs(
                SpatialAudioPlugin.distanceGain(distance, {
                  distanceModel,
                  refDistance,
                  maxDistance,
                  rolloffFactor,
                }) - gains[i++],
              ) < 1e-12,
            );
    assert.equal(i, gains.length);
  }
});

class Session extends EventTarget {
  inputSources = [];
  spaces = [];
  ends = 0;
  async requestReferenceSpace(type) {
    this.spaces.push(type);
    return { type };
  }
  requestAnimationFrame() {
    return 1;
  }
  cancelAnimationFrame() {}
  updateRenderState() {}
  async end() {
    this.ends++;
    this.dispatchEvent(new Event("end"));
  }
  change(added, removed) {
    this.dispatchEvent(
      Object.assign(new Event("inputsourceschange"), { added, removed }),
    );
  }
}
function present(session) {
  return startWebXRPresentation({
    session,
    renderer: { getXRCompatibleContext: async () => ({}) },
    scene: new FourScene(),
    referenceSpaceType: "local-floor",
    createLayer: () => ({}),
  });
}

test("session entry, explicit floor space, controller lifecycle and exit", async () => {
  // Babylon.js 9.40.0 resolves the same space and controller counts from these events.
  const session = new Session();
  const view = await present(session);
  assert.deepEqual(view.referenceSpace, { type: "local-floor" });
  assert.deepEqual(session.spaces, ["local-floor"]);
  const source = {
    handedness: "right",
    targetRayMode: "tracked-pointer",
    profiles: [],
    targetRaySpace: {},
    gripSpace: {},
  };
  for (const active of [true, false, true]) {
    session.change(active ? [source] : [], active ? [] : [source]);
    assert.equal(view.controllers.has(source), active);
    assert.equal(view.controllers.size, active ? 1 : 0);
  }
  await view.end();
  await view.end();
  assert.equal(session.ends, 1);
  assert.equal(view.controllers.size, 0);
  assert.equal(view.active, false);
});

test("reference space refusal ends the fourJS session before scheduling", async () => {
  const session = new Session();
  session.requestReferenceSpace = async () => {
    throw new Error("floor denied");
  };
  session.requestAnimationFrame = () => assert.fail("unexpected frame");
  await assert.rejects(present(session), /floor denied/);
  assert.equal(session.ends, 1);
});
