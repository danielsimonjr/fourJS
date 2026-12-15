import { it, expect } from "vitest";
import { WebXRController, Matrix4 } from "three";
import { trackWebXRInputs } from "../src/webxr-input.js";

function pose(x) {
  return {
    transform: {
      matrix: new Matrix4().makeTranslation(x, 1, 2).toArray(),
      position: { x, y: 1, z: 2 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}
it("matches r187 tracked ray fallback, system UI focus, actions and removal", () => {
  const source = {
    targetRaySpace: {},
    gripSpace: {},
    targetRayMode: "tracked-pointer",
  };
  const session = Object.assign(new EventTarget(), {
    inputSources: [source],
    visibilityState: "visible",
  });
  const space = {};
  const expected = [],
    actual = [];
  const native = trackWebXRInputs(session, space, (e) => actual.push(e.type));
  const ref = new WebXRController();
  const ray = ref.getTargetRaySpace(),
    grip = ref.getGripSpace();
  for (const type of ["connected", "select", "disconnected"])
    ray.addEventListener(type, () => expected.push(type));
  ref.connect(source);
  native.start();
  const tracker = native.controllers.get(source);
  let reads = 0;
  let primary = null,
    secondary = pose(7);
  const frame = {
    session,
    getPose(s, base) {
      reads++;
      expect(base).toBe(space);
      return s === source.targetRaySpace ? primary : secondary;
    },
  };
  const update = () => {
    ref.update(source, frame, space);
    native.update(frame);
    for (const [left, right] of [
      [tracker.targetRay, ray],
      [tracker.grip, grip],
    ]) {
      expect(left.visible).toBe(right.visible);
      if (left.visible)
        expect([left.position.x, left.position.y, left.position.z]).toEqual(
          right.position.toArray(),
        );
    }
  };
  update();
  expect(tracker.targetRay.position.x).toBe(7);
  primary = pose(2);
  update();
  expect(tracker.targetRay.position.x).toBe(2);
  ref.dispatchEvent({ type: "select", data: source });
  session.dispatchEvent(
    Object.assign(new Event("select"), { frame, inputSource: source }),
  );
  session.visibilityState = "visible-blurred";
  reads = 0;
  update();
  expect(reads).toBe(0);
  expect(tracker.targetRay.visible).toBe(false);
  session.visibilityState = "visible";
  primary = secondary = null;
  update();
  secondary = pose(-3);
  update();
  ref.disconnect(source);
  native.end();
  expect([tracker.targetRay.visible, tracker.grip.visible]).toEqual([
    ray.visible,
    grip.visible,
  ]);
  expect(actual).toEqual(expected);
  expect(actual).toEqual(["connected", "select", "disconnected"]);
});

it("matches r187 joint transforms and pinch hysteresis on tracked hand frames", () => {
  const hand = new Map(
    ["thumb-tip", "index-finger-tip"].map((jointName) => [
      jointName,
      { jointName },
    ]),
  );
  const source = { hand, targetRaySpace: {}, handedness: "left" };
  const session = Object.assign(new EventTarget(), {
    inputSources: [source],
    visibilityState: "visible",
  });
  const space = {},
    actual = [],
    expected = [];
  const native = trackWebXRInputs(session, space, (e) => {
    if (e.type.startsWith("pinch")) actual.push(e.type);
  });
  const ref = new WebXRController();
  const right = ref.getHandSpace();
  for (const type of ["pinchstart", "pinchend"])
    right.addEventListener(type, () => expected.push(type));
  ref.connect(source);
  native.start();
  const left = native.controllers.get(source).hand;
  for (const distance of [0.03, 0.014, 0.021, 0.026]) {
    const frame = {
      session,
      getPose: () => null,
      getJointPose: (joint) => ({
        ...pose(joint.jointName === "thumb-tip" ? 0 : distance),
        radius: 0.004,
      }),
    };
    ref.update(source, frame, space);
    native.update(frame);
    expect(left.pinching).toBe(right.inputState.pinching);
    for (const [key, joint] of left.joints) {
      expect(joint.position.x).toBe(right.joints[key].position.x);
      expect(joint.radius).toBe(right.joints[key].jointRadius);
    }
  }
  ref.disconnect(source);
  native.end();
  expect(actual).toEqual(expected);
  expect(actual).toEqual(["pinchstart", "pinchend"]);
});
