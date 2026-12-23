import assert from "node:assert/strict";
import { test } from "node:test";
import * as F from "../../../packages/animation/dist/index.js";
import { recorded } from "../recorded.mjs";

// Recorded targets and marker events after every step of each test.
const reference = recorded(import.meta.url);

const fps = 24;
const markers = [
  [3, "early"],
  [12, "left"],
  [12, "right"],
  [18, "late"],
];

function playback(t, mode, disabled) {
  const trace = reference(t.name);
  const events = [];
  const names = ["arm", "hand", "hand"];
  const targets = names.map((name) => ({ name, x: -1 }));
  const group = new F.AnimationTargetGroup(...targets);
  const mask = new F.AnimationGroupMask(
    [mode === "Include" ? "arm" : "hand"],
    F.AnimationGroupMaskMode[mode],
  );
  mask.disabled = disabled;
  group.mask = mask;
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
  t.after(() => assert.equal(trace.length, 0));
  function step(seconds) {
    const { x, events: expected } = trace.shift();
    mixer.advance(seconds);
    assert.deepEqual(events, expected);
    return x;
  }
  function check(seconds) {
    const x = step(seconds);
    assert.deepEqual(
      targets.map((v) => v.x),
      x,
    );
  }
  step(0);
  return { step, check, group, targets, events, mixer };
}

for (const mode of ["Include", "Exclude"])
  for (const disabled of [false, true])
    test(`playback with ${mode} mask, disabled=${disabled}`, (t) => {
      const { step, check, group, targets, events, mixer } = playback(
        t,
        mode,
        disabled,
      );
      check(0.25);
      assert.deepEqual(
        targets.map((v) => v.x),
        disabled ? [6, 6, 6] : [6, -1, -1],
      );
      mixer.pause();
      check(0);
      check(0.5);
      assert.deepEqual(events, ["early"]);
      mixer.resume();
      check(0);
      check(0.25);
      assert.deepEqual(events, ["early", "left", "right"]);
      group.mask.disabled = false;
      group.syncWithMask();
      group.removeUnmaskedAnimations();
      group.mask = null;
      assert.equal(group.cachedSize, 1);
      check(0.25);
      assert.deepEqual(events, ["early", "left", "right", "late"]);
      mixer.stop();
      // Babylon.js 9.40.0 differs here. Pruning two of three targets ends its
      // group early, so stop() leaves the last target running to 24.
      step(0.25);
      assert.equal(targets[0].x, 18);
    });

test("editing a mask joins the fourJS shared pose", (t) => {
  const { step, check, group, targets } = playback(t, "Include", true);
  step(0.25);
  group.mask.disabled = false;
  group.syncWithMask();
  step(0);
  check(0.25);
  group.mask.addTargetName("hand");
  group.syncWithMask();
  step(0);
  // Babylon.js 9.40.0 resumes each member clock instead.
  assert.deepEqual(step(0.25), [18, 12, 12]);
  assert.deepEqual(
    targets.map((v) => v.x),
    [18, 18, 18],
  );
});

test("reassigning the same mask waits for sync and ordinary stop freezes the pose", (t) => {
  const { step, check, group, targets, events, mixer } = playback(
    t,
    "Include",
    true,
  );
  step(0.125);
  const mask = group.mask;
  mask.disabled = false;
  group.mask = mask;
  check(0.125);
  assert.deepEqual(
    targets.map((v) => v.x),
    [6, 6, 6],
  );
  group.syncWithMask();
  step(0.125);
  mixer.stop();
  check(0.5);
  assert.deepEqual(
    targets.map((v) => v.x),
    [9, 6, 6],
  );
  assert.deepEqual(events, ["early"]);
});
