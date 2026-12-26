import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  BezierKeyframeTrack,
  cloneClip,
  findClipByName,
  fitClipDuration,
  keyframeOrder,
  numberAdapter,
  reorderKeyframeValues,
  subclip,
  trackFromFrames,
  trimClipToDuration,
  clipFromFrameRange,
  vector3Adapter,
} from "../src/index.js";
it("finds named clips and clones keys, derivative handles, and marker records independently", () => {
  const path = "v",
    t = new AnimationTrack({
      path,
      adapter: vector3Adapter,
      times: [0, 1, 2],
      values: [new Vector3(), new Vector3(1, 2, 3), new Vector3(3, 4, 5)],
    });
  const curve = new BezierKeyframeTrack({
    path: "x",
    adapter: numberAdapter,
    times: [0, 1],
    values: [0, 2],
    inHandles: [0, 0, 1, 2],
    outHandles: [0, 1, 1, 2],
  });
  const payload = {},
    original = new AnimationClip({
      name: "walk",
      duration: 8,
      tracks: [t, curve],
      events: [{ name: "cue", time: 3, payload }],
    });
  const copy = cloneClip(original, "walk-copy");
  expect(copy.duration).toBe(8);
  expect(copy.tracks[0].values[0]).not.toBe(t.values[0]);
  expect(copy.events[0]).not.toBe(original.events[0]);
  expect(copy.events[0].payload).toBe(payload);
  expect((copy.tracks[1] as BezierKeyframeTrack<number>).outHandles).not.toBe(
    curve.outHandles,
  );
  expect(findClipByName([original, copy], "walk")).toBe(original);
  expect(findClipByName({ clips: [copy] }, "walk-copy")).toBe(copy);
  expect(findClipByName([], "absent")).toBeUndefined();
  expect(fitClipDuration(original).duration).toBe(3);
  const trimmed = trimClipToDuration(original, 1.5);
  expect(trimmed.tracks[0].times).toEqual([0, 1]);
  expect(trimmed.events).toEqual([]);
  expect(trimmed.duration).toBe(1.5);
  expect(trimClipToDuration(trimmed).duration).toBe(1.5);
  const custom = subclip(original, 0, 1);
  const duplicated = cloneClip(custom);
  expect(duplicated.tracks[0].values[0]).not.toBe(custom.tracks[0].values[0]);
  expect(duplicated.tracks[1].sample(0.3, 0)).toBe(curve.sample(0.3, 0));
  const uncloneable = new AnimationClip({
    name: "custom",
    tracks: [{ ...custom.tracks[0], clone: undefined }],
  });
  expect(() => cloneClip(subclip(uncloneable, 0, 1))).toThrow(/clone/);
  expect(trimClipToDuration(custom).tracks[0].times).toEqual([0, 1]);
  expect(() =>
    trimClipToDuration(
      new AnimationClip({
        name: "external",
        tracks: [{ ...custom.tracks[0], trim: undefined }],
      }),
    ),
  ).toThrow(/trim/);
  expect(() => trimClipToDuration(original, -1)).toThrow(/duration/);
});
it("reorders packed Buffer keys without changing the source view", () => {
  const values = Buffer.from([0, 1, 2, 3, 4, 5]).subarray(1, 5);
  const result = reorderKeyframeValues(values, 2, [1, 0]);
  expect(Buffer.isBuffer(result)).toBe(true);
  expect([...result]).toEqual([3, 4, 1, 2]);
  expect([...values]).toEqual([1, 2, 3, 4]);
});
it("stably permutes packed arrays and typed storage while preserving the original buffers", () => {
  const times = [2, 0, 2, 1],
    order = keyframeOrder(times);
  expect(order).toEqual([1, 3, 0, 2]);
  const values = new Int16Array([10, 11, 20, 21, 30, 31, 40, 41]);
  const sorted = reorderKeyframeValues(values, 2, order);
  expect(sorted).toBeInstanceOf(Int16Array);
  expect([...sorted]).toEqual([20, 21, 40, 41, 10, 11, 30, 31]);
  expect(values[0]).toBe(10);
  expect(reorderKeyframeValues(["c", "a", "b"], 1, [1, 2, 0])).toEqual([
    "a",
    "b",
    "c",
  ]);
  expect(keyframeOrder([])).toEqual([]);
  for (const bad of [
    [0, 0],
    [0, 2],
    [-1, 1],
    [0.5, 1],
  ])
    expect(() => reorderKeyframeValues([1, 2], 1, bad)).toThrow(/permutation/);
  expect(() => reorderKeyframeValues(values, 0, order)).toThrow(/stride/);
  expect(() => reorderKeyframeValues(values, 1, order)).toThrow(/stride/);
  expect(() => keyframeOrder([NaN])).toThrow(/finite/);
});
it("builds channels from out-of-order sparse source frames and plays the values through bindings", () => {
  const target = { x: 0 };
  const options = { path: "x", adapter: numberAdapter };
  const t = trackFromFrames(
    options,
    [{ time: 2, v: 5 }, { time: 1 }, { time: 0, v: 1 }],
    (frame) => frame.v,
  );
  const mixer = new AnimationMixer(target).play(
    new AnimationClip({ name: "sparse", tracks: [t] }),
  );
  mixer.seek(1);
  expect(target.x).toBe(3);
  mixer.stop();
  expect(() =>
    trackFromFrames(options, [{ time: 1 }, { time: 1 }], () => 2),
  ).toThrow(/increasing/);
  expect(() =>
    trackFromFrames(options, [{ time: 0 }], () => undefined),
  ).toThrow(/keyframe/);
});

it("uses half-open frame ranges, preserves channel offsets and shifts markers and Bézier handles together", () => {
  const first = new BezierKeyframeTrack({
    path: "x",
    adapter: numberAdapter,
    times: [0, 1, 2, 3],
    values: [0, 1, 2, 3],
    inHandles: [0, 0, 1, 1, 2, 2, 3, 3],
    outHandles: [0, 0, 1, 1, 2, 2, 3, 3],
  });
  const second = trackFromFrames(
    { path: "y", adapter: numberAdapter },
    [
      { time: 1.5, v: 3 },
      { time: 3, v: 5 },
    ],
    (k) => k.v,
  );
  const c = new AnimationClip({
    name: "frames",
    tracks: [first, second],
    events: [{ name: "cue", time: 1.25 }],
  });
  const cut = clipFromFrameRange(c, 15, 90, 30);
  expect(cut.tracks.map((t) => t.times)).toEqual([[0, 1], [0.5]]);
  expect(cut.events[0].time).toBe(0.25);
  expect(cut.duration).toBe(1);
  expect((cut.tracks[0] as BezierKeyframeTrack<number>).outHandles[0]).toBe(0);
  expect(clipFromFrameRange(c, 100, 101).tracks).toEqual([]);
  expect(() => clipFromFrameRange(c, 2, 1)).toThrow(/bounds/);
  expect(clipFromFrameRange(subclip(c, 0, 2), 0, 60).duration).toBe(1.5);
});
