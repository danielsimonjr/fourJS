import { it, expect } from "vitest";
import * as T from "three";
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

it("reconciles validated track retiming, inclusive trims, held keys and clip operations", () => {
  const r = new T.NumberKeyframeTrack(".x", [0, 1, 2, 3, 4], [1, 1, 1, 3, 4]);
  const clip = new T.AnimationClip("take", 3, [r]);
  const native = parseThreeAnimationClip(clip.toJSON());
  expect(r.validate()).toBe(true);
  expect(clip.validate()).toBe(true);
  expect(T.AnimationClip.findByName([clip], "take")).toBe(clip);
  expect(findClipByName([native], "take")).toBe(native);
  const n = native.tracks[0];
  const copy = r.clone();
  expect(n.clone().values).toEqual([...copy.values]);
  r.scale(2);
  r.shift(0.5);
  r.trim(0.5, 6.5);
  const trimmed = n.retime(2, 0.5).trim(0.5, 6.5);
  expect(trimmed.times).toEqual([...r.times]);
  expect(trimmed.values).toEqual([...r.values]);
  r.optimize();
  expect([...r.times]).toEqual([0.5, 4.5, 6.5]);
  expect([...copy.times]).toEqual(n.times);
  const ref = new T.AnimationClip("take", 3, [copy]);
  ref.trim();
  expect(trimClipToDuration(native).tracks[0].times).toEqual([
    ...ref.tracks[0].times,
  ]);
  ref.optimize();
  const optimized = optimizeClip(trimClipToDuration(native));
  expect(optimized.tracks[0].times).toEqual([...ref.tracks[0].times]);
  expect(optimized.tracks[0].values).toEqual([...ref.tracks[0].values]);
  clip.resetDuration();
  expect(fitClipDuration(parseThreeAnimationClip(clip.toJSON())).duration).toBe(
    clip.duration,
  );
});

it("matches all four scalar interpolants, Bézier control metadata and quaternion rotation", () => {
  const ref = new T.NumberKeyframeTrack(".value", [0, 1, 2], [0, 4, 1]);
  for (const mode of [
    T.InterpolateDiscrete,
    T.InterpolateLinear,
    T.InterpolateSmooth,
    T.InterpolateBezier,
  ]) {
    ref.setInterpolation(mode);
    expect(ref.getInterpolation()).toBe(mode);
    if (mode === T.InterpolateBezier)
      ref.settings = {
        inTangents: Float32Array.of(0, 0, 0.75, 4, 1.75, 1),
        outTangents: Float32Array.of(0.25, 1, 1.25, 2, 2, 1),
      };
    const interp =
      mode === T.InterpolateDiscrete
        ? ref.InterpolantFactoryMethodDiscrete()
        : mode === T.InterpolateLinear
          ? ref.InterpolantFactoryMethodLinear()
          : mode === T.InterpolateSmooth
            ? ref.InterpolantFactoryMethodSmooth()
            : ref.InterpolantFactoryMethodBezier();
    const n = parseThreeAnimationClip(
      new T.AnimationClip("a", 2, [ref]).toJSON(),
    ).tracks[0];
    if (mode === T.InterpolateBezier) {
      const wire = writeThreeAnimationTrack(n);
      expect(T.AnimationUtils.hasTangents(ref.settings)).toBe(true);
      expect(wire.settings.inTangents).toEqual([...ref.settings.inTangents]);
      expect(wire.settings.outTangents).toEqual([...ref.settings.outTangents]);
    }
    for (const time of [0.25, 0.875, 1.25, 1.5])
      expect(n.sample(time, 0)).toBeCloseTo(interp.evaluate(time)[0], 4);
  }
  const q = new T.QuaternionKeyframeTrack(
    ".quaternion",
    [0, 2],
    [0, 0, 0, 1, 0, 1, 0, 0],
  );
  const qt = parseThreeAnimationClip(new T.AnimationClip("q", 2, [q]).toJSON())
    .tracks[0];
  const value = qt.sample(0.5, new Quaternion());
  const expected = q.InterpolantFactoryMethodLinear().evaluate(0.5);
  expect(q.getValueSize()).toBe(expected.length);
  [value.x, value.y, value.z, value.w].forEach((v, i) =>
    expect(v).toBeCloseTo(expected[i], 6),
  );
});

it("sorts tied vector samples, extracts frame windows and computes additive offsets", () => {
  const times = [2, 1, 1, 0],
    values = Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const sorted = T.AnimationUtils.getKeyframeOrder(times);
  expect(keyframeOrder(times)).toEqual(sorted);
  const packed = reorderKeyframeValues(values, 2, sorted);
  expect(packed).toEqual(T.AnimationUtils.sortedArray(values, 2, sorted));
  expect(T.AnimationUtils.isTypedArray(packed)).toBe(true);
  expect(packed).toEqual(
    T.AnimationUtils.convertArray([7, 8, 3, 4, 5, 6, 1, 2], Float32Array),
  );
  const clip = new T.AnimationClip("src", 3, [
    new T.NumberKeyframeTrack(".x", [0, 1, 2, 3], [2, 7, 4, 0]),
  ]);
  const n = parseThreeAnimationClip(clip.toJSON());
  const cut = T.AnimationUtils.subclip(clip, "part", 2, 6, 2);
  const part = clipFromFrameRange(n, 2, 6, 2, "part");
  expect(part.tracks[0].times).toEqual([...cut.tracks[0].times]);
  expect(part.tracks[0].values).toEqual([...cut.tracks[0].values]);
  const ref = T.AnimationUtils.makeClipAdditive(clip, 2, clip, 2);
  expect(makeAdditiveClip(n, 1).tracks[0].values).toEqual([
    ...ref.tracks[0].values,
  ]);
});

it("matches sparse sequence weights at keys and in-between frames", () => {
  const ref = T.AnimationClip.CreateFromMorphTargetSequence(
    "walk",
    ["a", "b", "c", "d"].map((name) => ({ name })),
    2,
    false,
  );
  const n = createMorphSequenceClip("walk", [0, 1, 2, 3], { fps: 2 });
  expect(n.duration).toBe(ref.duration);
  for (const [i, t] of n.tracks.entries()) {
    const interp = ref.tracks[i].createInterpolant();
    for (let step = 0; step <= 8; step++)
      expect(t.sample(step / 4, 0)).toBe(interp.evaluate(step / 4)[0]);
  }
});

it("binds, rebinds and releases group channels across membership edits", () => {
  const a = new T.Object3D(),
    b = new T.Object3D();
  const r = new T.PropertyBinding(a, ".position[x]");
  const x = { v: 1 },
    y = { v: 2 },
    n = createBinding(x, "v", numberAdapter);
  r.bind();
  r.setValue([4], 0);
  n.set(4);
  expect(a.position.x).toBe(x.v);
  r.unbind();
  r.bind();
  r.setValue([2], 0);
  n.set(2);
  expect(a.position.x).toBe(x.v);
  const group = new T.AnimationObjectGroup(a),
    native = new AnimationTargetGroup(x);
  const prop = ".position[x]";
  const subscriptions = group.subscribe_(
    prop,
    T.PropertyBinding.parseTrackName(prop),
  );
  const binding = T.PropertyBinding.create(group, prop),
    actual = createBinding(native, "v", numberAdapter);
  group.add(b);
  native.add(y);
  expect(native.size).toBe(subscriptions.length);
  binding.setValue([7], 0);
  actual.set(7);
  expect([x.v, y.v]).toEqual([a.position.x, b.position.x]);
  group.remove(b);
  native.remove(y);
  binding.setValue([8], 0);
  actual.set(8);
  expect([x.v, y.v]).toEqual([a.position.x, b.position.x]);
  group.uncache(b);
  native.uncache(y);
  expect(native.cachedSize).toBe(group.stats.objects.total);
  group.unsubscribe_(prop);
  native.uncacheBindings("v");
  expect(native.bindingCount).toBe(group.stats.bindingsPerObject);
});
