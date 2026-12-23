import { it, expect } from "vitest";
import { trackWebXRInputs } from "../src/webxr-input.js";

function pose(x) {
  return {
    transform: {
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 1, 2, 1],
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
  const actual = [];
  const native = trackWebXRInputs(session, space, (e) => actual.push(e.type));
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
  // Ray and grip positions of the r187 controller, or null while hidden
  const update = (ray, grip) => {
    native.update(frame);
    for (const [left, right] of [
      [tracker.targetRay, ray],
      [tracker.grip, grip],
    ]) {
      expect(left.visible).toBe(right !== null);
      if (right)
        expect([left.position.x, left.position.y, left.position.z]).toEqual(
          right,
        );
    }
  };
  update([7, 1, 2], [7, 1, 2]);
  expect(tracker.targetRay.position.x).toBe(7);
  primary = pose(2);
  update([2, 1, 2], [7, 1, 2]);
  expect(tracker.targetRay.position.x).toBe(2);
  session.dispatchEvent(
    Object.assign(new Event("select"), { frame, inputSource: source }),
  );
  session.visibilityState = "visible-blurred";
  reads = 0;
  update(null, null);
  expect(reads).toBe(0);
  expect(tracker.targetRay.visible).toBe(false);
  session.visibilityState = "visible";
  primary = secondary = null;
  update(null, null);
  secondary = pose(-3);
  update([-3, 1, 2], [-3, 1, 2]);
  native.end();
  expect([tracker.targetRay.visible, tracker.grip.visible]).toEqual([
    false,
    false,
  ]);
  // r187 dispatches the same three events.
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
    actual = [];
  const native = trackWebXRInputs(session, space, (e) => {
    if (e.type.startsWith("pinch")) actual.push(e.type);
  });
  native.start();
  const left = native.controllers.get(source).hand;
  // Pinch state of the r187 hand at each fingertip distance
  for (const [distance, pinching] of [
    [0.03, false],
    [0.014, true],
    [0.021, true],
    [0.026, false],
  ]) {
    const frame = {
      session,
      getPose: () => null,
      getJointPose: (joint) => ({
        ...pose(joint.jointName === "thumb-tip" ? 0 : distance),
        radius: 0.004,
      }),
    };
    native.update(frame);
    expect(left.pinching).toBe(pinching);
    for (const [key, joint] of left.joints) {
      expect(joint.position.x).toBe(key === "thumb-tip" ? 0 : distance);
      expect(joint.radius).toBe(0.004);
    }
  }
  native.end();
  expect(actual).toEqual(["pinchstart", "pinchend"]);
});
