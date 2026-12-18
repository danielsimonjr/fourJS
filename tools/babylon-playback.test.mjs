import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "@babylonjs/core";
import * as F from "../packages/animation/dist/index.js";

const fps = 24;
const markers = [
  [3, "early"],
  [12, "left"],
  [12, "right"],
  [18, "late"],
];

function playback(t, mode, disabled) {
  const engine = new B.NullEngine();
  t.after(() => engine.dispose());
  const scene = new B.Scene(engine);
  const reference = new B.AnimationGroup("pose", scene);
  const expectedEvents = [];
  const events = [];
  const names = ["arm", "hand", "hand"];
  const targets = names.map((name) => ({ name, x: -1 }));
  const expected = names.map((name) => ({ name, x: -1 }));
  for (const target of expected) {
    const animation = new B.Animation(
      target.name,
      "x",
      fps,
      B.Animation.ANIMATIONTYPE_FLOAT,
      B.Animation.ANIMATIONLOOPMODE_CONSTANT,
    );
    animation.setKeys([
      { frame: 0, value: 0 },
      { frame: fps, value: fps },
    ]);
    // One always-active target carries the clip markers.
    if (target.name === "arm")
      for (const [frame, label] of markers)
        animation.addEvent(
          new B.AnimationEvent(frame, () => expectedEvents.push(label)),
        );
    reference.addTargetedAnimation(animation, target);
  }
  const group = new F.AnimationTargetGroup(...targets);
  for (const [api, g] of [
    [B, reference],
    [F, group],
  ]) {
    const mask = new api.AnimationGroupMask(
      [mode === "Include" ? "arm" : "hand"],
      api.AnimationGroupMaskMode[mode],
    );
    mask.disabled = disabled;
    g.mask = mask;
  }
  const clip = new F.AnimationClip({
    name: "pose",
    tracks: [
      new F.AnimationTrack({
        path: "x",
        times: [0, 1],
        values: [0, fps],
        adapter: F.numberAdapter,
      }),
    ],
    events: markers.map(([frame, name]) => ({ time: frame / fps, name })),
  });
  const mixer = new F.AnimationMixer(group).play(clip, {
    onEvent: (e) => events.push(e.name),
  });
  reference.start(false);
  function step(seconds) {
    scene._animate(seconds * 1000);
    mixer.advance(seconds);
    assert.deepEqual(events, expectedEvents);
  }
  step(0);
  return { step, reference, group, targets, expected, events, mixer };
}

for (const mode of ["Include", "Exclude"])
  for (const disabled of [false, true])
    test(`playback with ${mode} mask, disabled=${disabled}`, (t) => {
      const { step, reference, group, targets, expected, events, mixer } =
        playback(t, mode, disabled);
      const check = (seconds) => {
        step(seconds);
        assert.deepEqual(targets, expected);
      };
      check(0.25);
      assert.deepEqual(
        targets.map((v) => v.x),
        disabled ? [6, 6, 6] : [6, -1, -1],
      );
      reference.pause();
      mixer.pause();
      check(0);
      check(0.5);
      assert.deepEqual(events, ["early"]);
      reference.restart();
      mixer.resume();
      check(0);
      check(0.25);
      assert.deepEqual(events, ["early", "left", "right"]);
      for (const g of [group, reference]) {
        g.mask.disabled = false;
        g.syncWithMask();
        g.removeUnmaskedAnimations();
        g.mask = null;
      }
      assert.equal(group.cachedSize, 1);
      assert.equal(reference.targetedAnimations.length, 1);
      check(0.25);
      assert.deepEqual(events, ["early", "left", "right", "late"]);
      reference.stop();
      mixer.stop();
      step(0.25);
      assert.equal(targets[0].x, 18);
      // In 9.40.0 pruning two of three targets ends the group early while
      // the remaining animatable still advances in the scene after stop().
      assert.equal(expected[0].x, 24);
    });

test("editing a mask resumes Babylon member clocks and joins the fourJS shared pose", (t) => {
  const { step, reference, group, targets, expected } = playback(
    t,
    "Include",
    true,
  );
  step(0.25);
  for (const g of [group, reference]) {
    g.mask.disabled = false;
    g.syncWithMask();
  }
  step(0);
  step(0.25);
  assert.deepEqual(targets, expected);
  for (const g of [group, reference]) {
    g.mask.addTargetName("hand");
    g.syncWithMask();
  }
  step(0);
  step(0.25);
  assert.deepEqual(
    expected.map((v) => v.x),
    [18, 12, 12],
  );
  assert.deepEqual(
    targets.map((v) => v.x),
    [18, 18, 18],
  );
});

test("reassigning the same mask waits for sync and ordinary stop freezes the pose", (t) => {
  const { step, reference, group, targets, expected, events, mixer } = playback(
    t,
    "Include",
    true,
  );
  step(0.125);
  for (const g of [group, reference]) {
    const mask = g.mask;
    mask.disabled = false;
    g.mask = mask;
  }
  step(0.125);
  assert.deepEqual(targets, expected);
  assert.deepEqual(
    targets.map((v) => v.x),
    [6, 6, 6],
  );
  for (const g of [group, reference]) g.syncWithMask();
  step(0.125);
  reference.stop();
  mixer.stop();
  step(0.5);
  assert.deepEqual(targets, expected);
  assert.deepEqual(
    targets.map((v) => v.x),
    [9, 6, 6],
  );
  assert.deepEqual(events, ["early"]);
});
