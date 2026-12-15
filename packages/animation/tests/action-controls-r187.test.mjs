import { expect, it } from "vitest";
import * as T from "three";
import { AnimationActionMixer, parseThreeAnimationClip } from "../src/index.js";

function pairs() {
  const root = new T.Object3D();
  root.x = 3;
  const target = { x: 3 };
  const ref = new T.AnimationMixer(root),
    native = new AnimationActionMixer(target);
  const start = new T.AnimationClip("start", 4, [
    new T.NumberKeyframeTrack(".x", [0, 4], [0, 16]),
  ]);
  const end = new T.AnimationClip("end", 2, [
    new T.NumberKeyframeTrack(".x", [0, 2], [24, 16]),
  ]);
  const r = new T.AnimationAction(ref, start),
    s = new T.AnimationAction(ref, end);
  const action = (clip) =>
    native.action(
      parseThreeAnimationClip(clip.toJSON(), { mapPath: () => "x" }),
    );
  const a = action(start),
    b = action(end);
  expect(r.getMixer()).toBe(ref);
  expect(a.mixer).toBe(native);
  expect(a.clip.name).toBe(r.getClip().name);
  expect(a.root).toBe(target);
  expect(r.getRoot()).toBe(ref.getRoot());
  expect(ref.getRoot()).toBe(root);
  function step(dt) {
    ref.update(dt);
    native.advance(dt);
    expect(target.x).toBeCloseTo(root.x, 5);
    expect(a.time).toBeCloseTo(r.time, 6);
    expect(a.effectiveWeight).toBeCloseTo(r.getEffectiveWeight(), 6);
    expect(a.effectiveTimeScale).toBeCloseTo(r.getEffectiveTimeScale(), 6);
    expect(a.running).toBe(r.isRunning());
    expect(a.scheduled).toBe(r.isScheduled());
  }
  return { step, a, b, r, s };
}
it("tracks scheduled playback, explicit weights, speed envelopes, cancellation and reset", () => {
  const { a, r, step } = pairs();
  r.startAt(0.5);
  a.startAt(0.5);
  r.setLoop(T.LoopPingPong, 2);
  a.setLoop("pingpong", 2);
  r.setEffectiveWeight(0.75);
  a.setWeight(0.75);
  r.setEffectiveTimeScale(2);
  a.setTimeScale(2);
  r.play();
  a.play();
  step(0.25);
  step(0.5);
  step(2);
  r.reset();
  a.reset();
  r.setDuration(8);
  a.setDuration(8);
  r.fadeIn(1);
  a.fadeIn(1);
  step(0.25);
  r.stopFading();
  a.stopFading();
  r.warp(0.5, 1, 1);
  a.warp(0.5, 1, 1);
  step(0.5);
  r.stopWarping();
  a.stopWarping();
  step(0.125);
  r.fadeOut(1);
  a.fadeOut(1);
  r.halt(1);
  a.halt(1);
  step(0.5);
  step(0.625);
  r.stop();
  a.stop();
  step(0);
});
it("keeps an incoming action unscheduled until play and coordinates both warped fades", () => {
  const { a, b, r, s, step } = pairs();
  r.play();
  a.play();
  step(0.125);
  expect(s.crossFadeFrom(r, 1, true)).toBe(s);
  expect(b.crossFadeFrom(a, 1, true)).toBe(b);
  expect(b.scheduled).toBe(s.isScheduled());
  s.play();
  b.play();
  step(0.25);
  step(0.5);
  s.syncWith(r);
  b.syncWith(a);
  expect(b.time).toBe(s.time);
  expect(b.timeScale).toBe(s.timeScale);
  s.crossFadeTo(r, 1);
  b.crossFadeTo(a, 1);
  step(0.125);
  step(0.375);
  r.stop();
  s.stop();
  a.stop();
  b.stop();
});
