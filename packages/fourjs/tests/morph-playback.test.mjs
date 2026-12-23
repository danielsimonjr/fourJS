import { expect, it } from "vitest";
import { createMorphSequenceClip } from "@fourjs/animation";
import { MorphWeights } from "@fourjs/scene";
import { MorphClipPlayback } from "../src/morph-clip-playback.ts";
import { MorphBlendPlayback } from "../src/morph-playback.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function compare(weights, expected) {
  for (let i = 0; i < weights.length; i++)
    expect(weights[i]).toBeCloseTo(expected[i], 5);
}
it("matches r187 track-count speed, reversal, named clip switches and rest restoration", () => {
  const r187 = recording.inOrder("track-count speed and reversal");

  const target = new MorphWeights(6);
  const n = new MorphClipPlayback(target, [
    createMorphSequenceClip("run", [0, 1, 2], { fps: 10 }),
    createMorphSequenceClip("walk", [3, 4, 5], { fps: 10 }),
  ]);
  n.update(0.1);
  for (const [name, fps] of [
    ["run", 2],
    ["walk", 1.25],
    ["run", 0],
  ]) {
    n.playAnimation(name, fps);
    for (const [i, dt] of [0.0008, 0.1, 0.007, 0.022, 0.003].entries()) {
      if (i === 2) {
        n.direction = -1;
      }
      if (i === 4) {
        n.direction = 1;
      }
      n.update(dt);
      compare(target.weights, r187("weights"));
    }
  }
  target.weights[5] = 0.375;
  expect(() => n.playAnimation("absent", 1)).toThrow();
  compare(target.weights, r187("after unknown clip"));
  expect(() => n.playAnimation("run", Infinity)).toThrow();
});
it("matches r187 simultaneous weighted ranges, frame-based FPS, explicit timing and mirrored bounces", () => {
  const r187 = recording.inOrder("simultaneous weighted ranges");

  const target = new MorphWeights(6),
    n = new MorphBlendPlayback(target);
  n.autoCreateAnimations(
    ["run01", "run02", "run03", "walk01", "walk02", "walk03"],
    7,
  );
  for (const name of ["run", "walk"]) {
    n.playAnimation(name);
  }
  const walk = n.actions.get("walk");
  walk.direction = -1;
  walk.weight = 0.3;
  walk.mirrored = true;
  walk.time = 0.2;
  const run = n.actions.get("run");
  run.duration = 0.7;
  for (let k = 0; k < 75; k++) {
    if (k === 15) {
      n.setAnimationFPS("run", 12);
    }
    if (k === 40) {
      n.stopAnimation("walk");
    }
    const delta = 0.001 + (k % 9) * 0.031;
    n.update(delta);
    compare(target.weights, r187("weights"));
    expect(walk.time).toBeCloseTo(r187("walk time"), 10);
    expect(run.duration).toBeCloseTo(r187("run duration"), 10);
  }
  n.createAnimation("hold", 4, 4, 12);
  n.playAnimation("hold");
  n.update(0.1);
  expect(target.weights[4]).toBe(1);
  expect(() => n.createAnimation("bad", 0, 6, 1)).toThrow();
  expect(() => n.setAnimationFPS("run", 0)).toThrow();
});
