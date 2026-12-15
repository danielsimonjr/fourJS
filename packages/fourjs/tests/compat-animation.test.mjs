import { expect, it } from "vitest";
import * as three from "three";
import * as animation from "../src/compat/animation.js";
import { Object3D } from "../src/compat/object3d.js";
import { AnimationActionMixer } from "@fourjs/animation";

const four = { ...animation, Object3D };

function transforms(api) {
  const root = new api.Object3D(),
    joint = new api.Object3D();
  root.add(joint);
  joint.name = "elbow";
  root.position.set(1, 2, 3);
  const clip = new api.AnimationClip("pose", -1, [
    new api.VectorKeyframeTrack(".position", [0, 2], [0, 2, 4, 4, 6, 8]),
    new api.QuaternionKeyframeTrack(
      "elbow.quaternion",
      [0, 2],
      [0, 0, 0, 1, 0, 0, 1, 0],
    ),
    new api.NumberKeyframeTrack("elbow.position[x]", [0, 1, 2], [-1, 2, 0]),
    new api.VectorKeyframeTrack(
      ".scale",
      [0, 1, 2],
      [1, 1, 1, 2, 3, 4, 1, 1, 1],
      api.InterpolateDiscrete,
    ),
  ]);
  root.animations = [clip];
  const mixer = new api.AnimationMixer(root);
  const action = mixer.clipAction("pose");
  expect(clip.duration).toBe(2);
  expect(mixer.existingAction(clip)).toBe(action);
  expect(action.getRoot()).toBe(root);
  expect(action.getClip()).toBe(clip);
  expect(action.getMixer()).toBe(mixer);
  expect(mixer.clipAction(clip)).toBe(action);
  expect(mixer.clipAction("unknown")).toBeNull();
  return { root, joint, mixer, action, clip };
}
function pose({ root, joint, mixer, action }) {
  return [
    ...root.position.toArray(),
    ...root.scale.toArray(),
    ...joint.quaternion.toArray(),
    joint.position.x,
    mixer.time,
    action.time,
  ];
}
function compare(a, b) {
  const expected = pose(b);
  pose(a).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 5));
  expect(a.action.isRunning()).toBe(b.action.isRunning());
  expect(a.action.isScheduled()).toBe(b.action.isScheduled());
}

it("plays r187 transform keys on live native nodes and restores the original pose", () => {
  const a = transforms(four),
    b = transforms(three);
  expect(a.mixer.native).toBeInstanceOf(AnimationActionMixer);
  a.action.play();
  b.action.play();
  for (const dt of [0.25, 0.5, 0.25, 0.5, 0.75]) {
    a.mixer.update(dt);
    b.mixer.update(dt);
    compare(a, b);
    expect(a.root.native.position.x).toBeCloseTo(b.root.position.x);
    expect(a.joint.native.rotation.z).toBeCloseTo(b.joint.quaternion.z);
  }
  a.mixer.setTime(0.25);
  b.mixer.setTime(0.25);
  compare(a, b);
  a.action.stop();
  b.action.stop();
  compare(a, b);
  a.mixer.uncacheClip(a.clip);
  expect(a.mixer.existingAction(a.clip)).toBeNull();
});

it.each([three.LoopOnce, three.LoopPingPong, three.LoopRepeat])(
  "matches loop and finish events for mode %i",
  (mode) => {
    const a = transforms(four),
      b = transforms(three);
    function play({ mixer, action }) {
      const log = [];
      for (const type of ["finished", "loop"])
        mixer.addEventListener(type, (event) => {
          expect(event.action).toBe(action);
          expect(event.target).toBe(mixer);
          log.push([event.type, event.direction, event.loopDelta]);
        });
      action.clampWhenFinished = true;
      action.setLoop(mode, mode === three.LoopOnce ? 0 : 2).play();
      return log;
    }
    const actual = play(a),
      expected = play(b);
    for (const dt of [0.5, 1.75, 0.5, 1.5, 0, 0.25]) {
      a.mixer.update(dt);
      b.mixer.update(dt);
      compare(a, b);
      expect(actual).toEqual(expected);
    }
    a.mixer.stopAllAction();
    b.mixer.stopAllAction();
  },
);

it("schedules both directions of a crossfade without implicitly starting the destination", () => {
  function run(api) {
    const { root, mixer, action } = transforms(api);
    const next = mixer.clipAction(
      new api.AnimationClip("target", 2, [
        new api.VectorKeyframeTrack(".position", [0, 2], [6, 7, 8, 8, 9, 10]),
      ]),
    );
    action.play();
    mixer.update(0.1);
    expect(action.crossFadeTo(next, 1, false)).toBe(next);
    expect(next.isScheduled()).toBe(false);
    next.play();
    const values = [];
    for (const dt of [0.25, 0.5, 0.35]) {
      mixer.update(dt);
      values.push(
        root.position.x,
        action.getEffectiveWeight(),
        next.getEffectiveWeight(),
      );
    }
    action.reset().crossFadeFrom(next, 0.5, true).play();
    mixer.update(0.25);
    values.push(
      root.position.x,
      action.getEffectiveWeight(),
      next.getEffectiveWeight(),
    );
    mixer.stopAllAction();
    return values;
  }
  const expected = run(three);
  run(four).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 5));
});

it("supports optional roots, binding by UUID and scalar Euler animation", () => {
  const a = transforms(four);
  const rotation = new four.NumberKeyframeTrack(
    a.joint.uuid + ".rotation[y]",
    [0, 1],
    [0, Math.PI],
  );
  const clip = new four.AnimationClip("turn", -1, [rotation]);
  const action = a.mixer.clipAction(clip, a.joint);
  action.play();
  a.mixer.update(0.5);
  expect(a.joint.rotation.y).toBeCloseTo(Math.PI / 2);
  expect(a.joint.native.rotation.y).toBeCloseTo(Math.SQRT1_2);
  a.mixer.uncacheRoot(a.joint);
  expect(action.isScheduled()).toBe(false);
  expect(a.joint.rotation.y).toBeCloseTo(0);
  expect(a.mixer.existingAction(clip, a.joint)).toBeNull();
});

it("rejects missing nodes, unsupported properties and invalid layouts before changing a pose", () => {
  const a = transforms(four);
  a.action.play();
  a.mixer.update(0.25);
  const initial = pose(a);
  for (const name of [
    ".material.opacity",
    "missing.position[x]",
    ".position",
    ".constructor.name",
    ".quaternion[x]",
  ]) {
    const clip = new four.AnimationClip("", 1, [
      new four.NumberKeyframeTrack(name, [0, 1], [0, 2]),
    ]);
    expect(() => a.mixer.clipAction(clip)).toThrow();
    expect(a.mixer.existingAction(clip)).toBeNull();
    expect(pose(a)).toEqual(initial);
  }
  a.action.stop();
});

it("preserves signed deltas, explicit zero-step evaluation, pause and disabled state", () => {
  const a = transforms(four),
    b = transforms(three);
  function step(dt) {
    a.mixer.update(dt);
    b.mixer.update(dt);
    compare(a, b);
    expect(a.action.getEffectiveWeight()).toBeCloseTo(
      b.action.getEffectiveWeight(),
    );
    expect(a.action.getEffectiveTimeScale()).toBeCloseTo(
      b.action.getEffectiveTimeScale(),
    );
  }
  step(0.25);
  for (const { action } of [a, b]) {
    action.time = 1.25;
    action.play();
  }
  step(0);
  step(-0.5);
  step(-1);
  a.action.paused = b.action.paused = true;
  step(0.5);
  a.action.paused = b.action.paused = false;
  a.action.enabled = b.action.enabled = false;
  step(0.5);
  a.action.enabled = b.action.enabled = true;
  a.mixer.timeScale = b.mixer.timeScale = -1;
  step(0.25);
  a.mixer.stopAllAction();
  b.mixer.stopAllAction();
});

it("samples a multi-loop final crossing at the r187 phase then holds the prior phase", () => {
  const a = transforms(four),
    b = transforms(three);
  for (const { action } of [a, b]) {
    action.clampWhenFinished = true;
    action.setLoop(three.LoopPingPong, 3).play();
  }
  for (const dt of [0.25, 6, 0]) {
    a.mixer.update(dt);
    b.mixer.update(dt);
    compare(a, b);
  }
  a.action.stop();
  b.action.stop();
});

it("uses the same reverse ping-pong phase on a signed finishing update and a paused zero step", () => {
  const a = transforms(four),
    b = transforms(three);
  for (const { action } of [a, b]) {
    action.clampWhenFinished = true;
    action.setLoop(three.LoopPingPong, 2).play();
  }
  for (const dt of [-6.25, 0]) {
    a.mixer.update(dt);
    b.mixer.update(dt);
    compare(a, b);
  }
  a.action.stop();
  b.action.stop();
});
