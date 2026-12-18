import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NullEngine,
  Scene,
  WebXRSessionManager,
  WebXRInput,
} from "@babylonjs/core";
import { _CreateSpatialAudioListener } from "@babylonjs/core/AudioV2/webAudio/subProperties/spatialWebAudioListener.js";
import { _SpatialWebAudioSubNode } from "@babylonjs/core/AudioV2/webAudio/subNodes/spatialWebAudioSubNode.js";
import { SpatialAudioPlugin } from "../packages/fourjs/dist/scene-audio.js";
import { startWebXRPresentation } from "../packages/fourjs/dist/webxr.js";
import { Group, Scene as FourScene } from "../packages/scene/dist/index.js";
import { Vector3 } from "../packages/math/dist/index.js";

test("right-handed Web Audio listener for rotations around all three axes", (t) => {
  const listener = {};
  for (const key of ["position", "forward", "up"])
    for (const axis of "XYZ") listener[key + axis] = { value: 0 };
  const node = new Group(),
    plugin = new SpatialAudioPlugin(node, listener);
  let orientation, position;
  const ref = _CreateSpatialAudioListener(
    {
      _audioContext: {
        listener: {
          setOrientation(...values) {
            orientation = values;
          },
          setPosition(...values) {
            position = values;
          },
        },
      },
    },
    false,
    0,
  );
  t.after(() => ref.dispose());
  for (const axis of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ])
    for (const angle of [-1.5, 0.01, Math.PI / 2, Math.PI]) {
      node.position.set(...axis);
      node.transform.rotation.setFromAxisAngle(new Vector3(...axis), angle);
      plugin.update();
      ref.position.set(...axis);
      const { x, y, z, w } = node.transform.rotation;
      ref.rotationQuaternion.set(x, y, z, w);
      ref.update();
      const read = (key) =>
        Array.from("XYZ", (axis) => listener[key + axis].value);
      assert.deepEqual(read("position"), position);
      [...read("forward"), ...read("up")].forEach((v, i) =>
        assert(Math.abs(v - orientation[i]) < 1e-6),
      );
    }
});

test("offline distance gain against Babylon's non-panning attenuation", () => {
  for (const distanceModel of ["linear", "inverse", "exponential"])
    for (const refDistance of [0, 1, 4])
      for (const maxDistance of [1, 20])
        for (const rolloffFactor of [0, 0.25, 1, 2])
          for (const distance of [0, 0.5, 1, 3, 10, 20, 100]) {
            const parameters = {
              distanceModel,
              refDistance,
              maxDistance,
              rolloffFactor,
            };
            const sink = {};
            _SpatialWebAudioSubNode.prototype._updateAttenuation.call({
              ...parameters,
              minDistance: refDistance,
              _panningEnabled: false,
              engine: { listener: { position: { x: 1, y: 0, z: 0 } } },
              position: { x: distance + 1, y: 0, z: 0 },
              _attenuation: sink,
            });
            assert(
              Math.abs(
                SpatialAudioPlugin.distanceGain(distance, parameters) -
                  sink.targetValue,
              ) < 1e-12,
            );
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

test("session entry, explicit floor space, controller lifecycle and exit", async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const manager = new WebXRSessionManager(new Scene(engine));
  const reference = new Session(),
    session = new Session();
  manager._xrNavigator = {
    xr: {
      requestSession: async (mode) => {
        assert.equal(mode, "immersive-vr");
        return reference;
      },
    },
  };
  const input = new WebXRInput(manager, null, {
    disableOnlineControllerRepository: true,
    doNotLoadControllerMeshes: true,
  });
  t.after(() => {
    input.dispose();
    manager.dispose();
  });
  await manager.initializeSessionAsync("immersive-vr");
  const space = await manager.setReferenceSpaceTypeAsync("local-floor");
  const view = await present(session);
  assert.deepEqual(view.referenceSpace, space);
  assert.deepEqual(reference.spaces, ["local-floor", "viewer"]);
  assert.deepEqual(session.spaces, ["local-floor"]);
  const source = {
    handedness: "right",
    targetRayMode: "tracked-pointer",
    profiles: [],
    targetRaySpace: {},
    gripSpace: {},
  };
  for (const active of [true, false, true]) {
    for (const host of [reference, session])
      host.change(active ? [source] : [], active ? [] : [source]);
    assert.equal(view.controllers.has(source), active);
    assert.equal(input.controllers.length, view.controllers.size);
  }
  await manager.exitXRAsync();
  await view.end();
  await view.end();
  assert.equal(session.ends, 1);
  assert.equal(reference.ends, 1);
  assert.equal(input.controllers.length, 0);
  assert.equal(view.controllers.size, 0);
  assert.equal(view.active, false);
  assert.equal(manager.inXRSession, false);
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
