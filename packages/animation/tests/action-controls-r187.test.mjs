import { expect, it } from "vitest";
import { AnimationActionMixer, parseThreeAnimationClip } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([
  ["scheduled playback and envelope cancellation", false],
  ["incoming activation and warped crossfades", true],
])("compares %s with r187", (name, crossfade) => {
  // The r187 state after each step, plus the two clips as r187 writes them.
  const reference = recording(name);
  const target = { x: 3 };
  const native = new AnimationActionMixer(target);
  const action = (clip) =>
    native.action(parseThreeAnimationClip(clip, { mapPath: () => "x" }));
  const a = action(reference.start),
    b = action(reference.end);
  expect(a.mixer).toBe(native);
  expect(a.clip.name).toBe("start");
  expect(a.root).toBe(target);
  const frames = reference.frames.values();
  function step(dt) {
    const expected = frames.next().value;
    native.advance(dt);
    expect(target.x).toBeCloseTo(expected.x, 5);
    expect(a.time).toBeCloseTo(expected.time, 6);
    expect(a.effectiveWeight).toBeCloseTo(expected.weight, 6);
    expect(a.effectiveTimeScale).toBeCloseTo(expected.timeScale, 6);
    expect(a.running).toBe(expected.running);
    expect(a.scheduled).toBe(expected.scheduled);
  }
  if (!crossfade) {
    a.startAt(0.5);
    a.setLoop("pingpong", 2);
    a.setWeight(0.75);
    a.setTimeScale(2);
    a.play();
    step(0.25);
    step(0.5);
    step(2);
    a.reset();
    a.setDuration(8);
    a.fadeIn(1);
    step(0.25);
    a.stopFading();
    a.warp(0.5, 1, 1);
    step(0.5);
    a.stopWarping();
    step(0.125);
    a.fadeOut(1);
    a.halt(1);
    step(0.5);
    step(0.625);
    a.stop();
    step(0);
    return;
  }
  a.play();
  step(0.125);
  expect(b.crossFadeFrom(a, 1, true)).toBe(b);
  expect(b.scheduled).toBe(reference.incomingScheduled);
  b.play();
  step(0.25);
  step(0.5);
  b.syncWith(a);
  expect(b.time).toBe(reference.synced.time);
  expect(b.timeScale).toBe(reference.synced.timeScale);
  b.crossFadeTo(a, 1);
  step(0.125);
  step(0.375);
  a.stop();
  b.stop();
});
