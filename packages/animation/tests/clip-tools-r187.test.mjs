import { it, expect } from "vitest";
import { Quaternion } from "@fourjs/math";
import {
  AnimationTargetGroup,
  createBinding,
  numberAdapter,
  parseThreeAnimationClip,
  writeThreeAnimationTrack,
  fitClipDuration,
  trimClipToDuration,
  optimizeClip,
  findClipByName,
  clipFromFrameRange,
  keyframeOrder,
  reorderKeyframeValues,
  createMorphSequenceClip,
  makeAdditiveClip,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("reconciles validated track retiming, inclusive trims, held keys and clip operations", () => {
  // The r187 clip, then its keys after each edit.
  const reference = recording("clip edits");
  const native = parseThreeAnimationClip(reference.written);
  expect(findClipByName([native], "take")).toBe(native);
  const n = native.tracks[0];
  expect(n.clone().values).toEqual(reference.cloned.values);
  const trimmed = n.retime(2, 0.5).trim(0.5, 6.5);
  expect(trimmed.times).toEqual(reference.retimed.times);
  expect(trimmed.values).toEqual(reference.retimed.values);
  expect(n.times).toEqual(reference.cloned.times);
  expect(trimClipToDuration(native).tracks[0].times).toEqual(
    reference.trimmed.times,
  );
  const optimized = optimizeClip(trimClipToDuration(native));
  expect(optimized.tracks[0].times).toEqual(reference.optimized.times);
  expect(optimized.tracks[0].values).toEqual(reference.optimized.values);
  expect(
    fitClipDuration(parseThreeAnimationClip(reference.edited)).duration,
  ).toBe(reference.duration);
});

it("matches all four scalar interpolants, Bézier control metadata and quaternion rotation", () => {
  const sampleTimes = [0.25, 0.875, 1.25, 1.5];
  for (const mode of ["Discrete", "Linear", "Smooth", "Bezier"]) {
    const reference = recording(`${mode} track`);
    const n = parseThreeAnimationClip(reference.clip).tracks[0];
    if (mode === "Bezier") {
      const wire = writeThreeAnimationTrack(n);
      expect(wire.settings.inTangents).toEqual([0, 0, 0.75, 4, 1.75, 1]);
      expect(wire.settings.outTangents).toEqual([0.25, 1, 1.25, 2, 2, 1]);
    }
    for (const [i, time] of sampleTimes.entries())
      expect(n.sample(time, 0)).toBeCloseTo(reference.samples[i], 4);
  }
  const { clip, sample } = recording("quaternion track");
  const value = parseThreeAnimationClip(clip).tracks[0].sample(
    0.5,
    new Quaternion(),
  );
  [value.x, value.y, value.z, value.w].forEach((v, i) =>
    expect(v).toBeCloseTo(sample[i], 6),
  );
});

it("sorts tied vector samples, extracts frame windows and computes additive offsets", () => {
  const times = [2, 1, 1, 0],
    values = Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  // Results of r187 AnimationUtils.
  const reference = recording("sorting, subclip and additive offsets");
  expect(keyframeOrder(times)).toEqual(reference.order);
  const packed = reorderKeyframeValues(values, 2, reference.order);
  expect(packed).toEqual(reference.sorted);
  expect(packed).toEqual(Float32Array.of(7, 8, 3, 4, 5, 6, 1, 2));
  const n = parseThreeAnimationClip(reference.clip);
  const part = clipFromFrameRange(n, 2, 6, 2, "part");
  expect(part.tracks[0].times).toEqual(reference.cut.times);
  expect(part.tracks[0].values).toEqual(reference.cut.values);
  expect(makeAdditiveClip(n, 1).tracks[0].values).toEqual(reference.additive);
});

it("matches sparse sequence weights at keys and in-between frames", () => {
  // Duration, then nine samples a quarter second apart for each r187 track.
  const reference = recording("morph sequence");
  const n = createMorphSequenceClip("walk", [0, 1, 2, 3], { fps: 2 });
  expect(n.duration).toBe(reference.duration);
  for (const [i, t] of n.tracks.entries()) {
    for (let step = 0; step <= 8; step++)
      expect(t.sample(step / 4, 0)).toBe(reference.samples[i][step]);
  }
});

it("binds, rebinds and releases group channels across membership edits", () => {
  // r187 values after each write, and the group's subscription and cache counts.
  const reference = recording("group channels");
  const x = { v: 1 },
    y = { v: 2 },
    n = createBinding(x, "v", numberAdapter);
  n.set(4);
  expect(x.v).toBe(reference.single[0]);
  n.set(2);
  expect(x.v).toBe(reference.single[1]);
  const native = new AnimationTargetGroup(x);
  const actual = createBinding(native, "v", numberAdapter);
  native.add(y);
  expect(native.size).toBe(reference.size);
  actual.set(7);
  expect([x.v, y.v]).toEqual(reference.grouped[0]);
  native.remove(y);
  actual.set(8);
  expect([x.v, y.v]).toEqual(reference.grouped[1]);
  native.uncache(y);
  expect(native.cachedSize).toBe(reference.cached);
  native.uncacheBindings("v");
  expect(native.bindingCount).toBe(reference.bindings);
});
