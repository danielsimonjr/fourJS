import { expect, it } from "vitest";
import {
  AnimationMixer,
  createMorphSequenceClip,
  createNamedMorphClips,
} from "../src/index.js";
it("plays target indices on real typed weights and closes the last-to-first interval", () => {
  const target = { weights: new Float32Array(4) },
    clip = createMorphSequenceClip("walk", [2, 0, 3], { fps: 2 });
  const mixer = new AnimationMixer(target).play(clip);
  for (const [time, expected] of [
    [0, [0, 0, 1, 0]],
    [0.25, [0.5, 0, 0.5, 0]],
    [0.75, [0.5, 0, 0, 0.5]],
    [1.25, [0, 0, 0.5, 0.5]],
    [1.5, [0, 0, 1, 0]],
  ] as const) {
    mixer.seek(time);
    expect(Array.from(target.weights)).toEqual(expected);
  }
  expect(clip.duration).toBe(1.5);
});
it("holds repeated frames and leaves a nonlooping sequence on its final pose", () => {
  const target = { shape: { values: [0, 0] } },
    clip = createMorphSequenceClip("blink", [0, 0, 1, 0], {
      fps: 1,
      loop: false,
      weightPath: "shape.values",
    });
  const m = new AnimationMixer(target).play(clip);
  for (const [time, weights] of [
    [0.5, [1, 0]],
    [1.5, [0.5, 0.5]],
    [2, [0, 1]],
    [3, [1, 0]],
  ] as const) {
    m.seek(time);
    expect(target.shape.values).toEqual(weights);
  }
  const still = createMorphSequenceClip("still", [1], { fps: 30, loop: false });
  expect(still.duration).toBe(0);
  expect(still.tracks[0].sample(0, 0)).toBe(1);
});
it("groups interleaved names by numeric suffix and retains original binding indices", () => {
  const clips = createNamedMorphClips(
    ["run10", "jump002", "neutral", "run01", "jump001", "run3", "123"],
    { fps: 10 },
  );
  expect(clips.map((c) => c.name)).toEqual(["run", "jump"]);
  expect(clips[0].tracks.map((t) => t.path)).toEqual([
    "weights.3",
    "weights.5",
    "weights.0",
  ]);
  expect(clips[1].tracks.map((t) => t.path)).toEqual([
    "weights.4",
    "weights.1",
  ]);
});
it("rejects empty sequences, invalid target indices and unrepresentable timing", () => {
  for (const n of [-1, 0.5, NaN])
    expect(() => createMorphSequenceClip("x", [n], { fps: 1 })).toThrow();
  for (const fps of [0, -1, NaN, Infinity, Number.MIN_VALUE])
    expect(() => createMorphSequenceClip("x", [1, 2], { fps })).toThrow();
  expect(() => createMorphSequenceClip("x", [], { fps: 2 })).toThrow();
  expect(() =>
    createMorphSequenceClip("x", [1], { fps: 2, weightPath: "" }),
  ).toThrow();
});
