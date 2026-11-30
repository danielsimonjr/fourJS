import { expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, AnimationClip } from "three";
import { MorphAnimMesh } from "three/addons/misc/MorphAnimMesh.js";
import { MorphBlendMesh } from "three/addons/misc/MorphBlendMesh.js";
import { createMorphSequenceClip } from "@fourjs/animation";
import { MorphWeights } from "@fourjs/scene";
import { MorphClipPlayback } from "../src/morph-clip-playback.ts";
import { MorphBlendPlayback } from "../src/morph-playback.ts";

function referenceGeometry() {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  const attrs = ["run01", "run02", "run03", "walk01", "walk02", "walk03"].map(
    (name, i) => {
      const attr = new Float32BufferAttribute([i, i, 1], 3);
      attr.name = name;
      return attr;
    },
  );
  geo.morphAttributes.position = attrs;
  geo.animations = AnimationClip.CreateClipsFromMorphTargetSequences(
    attrs,
    10,
    false,
  );
  return geo;
}
function compare(weights, mesh) {
  for (let i = 0; i < weights.length; i++)
    expect(weights[i]).toBeCloseTo(mesh.morphTargetInfluences[i], 5);
}
it("matches r187 track-count speed, reversal, named clip switches and rest restoration", () => {
  const r = new MorphAnimMesh(referenceGeometry()),
    target = new MorphWeights(6);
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
    r.playAnimation(name, fps);
    for (const [i, dt] of [0.0008, 0.1, 0.007, 0.022, 0.003].entries()) {
      if (i === 2) {
        n.direction = -1;
        r.setDirectionBackward();
      }
      if (i === 4) {
        n.direction = 1;
        r.setDirectionForward();
      }
      n.update(dt);
      r.updateAnimation(dt);
      compare(target.weights, r);
    }
  }
  target.weights[5] = r.morphTargetInfluences[5] = 0.375;
  expect(() => n.playAnimation("absent", 1)).toThrow();
  expect(() => r.playAnimation("absent", 1)).toThrow();
  compare(target.weights, r);
  expect(() => n.playAnimation("run", Infinity)).toThrow();
});
it("matches r187 simultaneous weighted ranges, frame-based FPS, explicit timing and mirrored bounces", () => {
  const geo = referenceGeometry(),
    r = new MorphBlendMesh(geo),
    target = new MorphWeights(6),
    n = new MorphBlendPlayback(target);
  const names = geo.morphAttributes.position.map((attr) => attr.name);
  r.autoCreateAnimations(7);
  n.autoCreateAnimations(names, 7);
  for (const name of ["run", "walk"]) {
    n.playAnimation(name);
    r.playAnimation(name);
  }
  const walk = n.actions.get("walk");
  walk.direction = -1;
  r.setAnimationDirectionBackward("walk");
  walk.weight = 0.3;
  r.setAnimationWeight("walk", 0.3);
  r.animationsMap.walk.mirroredLoop = true;
  walk.mirrored = true;
  walk.time = 0.2;
  r.setAnimationTime("walk", 0.2);
  const run = n.actions.get("run");
  run.duration = 0.7;
  r.setAnimationDuration("run", 0.7);
  for (let k = 0; k < 75; k++) {
    if (k === 15) {
      n.setAnimationFPS("run", 12);
      r.setAnimationFPS("run", 12);
    }
    if (k === 40) {
      n.stopAnimation("walk");
      r.stopAnimation("walk");
    }
    const delta = 0.001 + (k % 9) * 0.031;
    n.update(delta);
    r.update(delta);
    compare(target.weights, r);
    expect(walk.time).toBeCloseTo(r.getAnimationTime("walk"), 10);
    expect(run.duration).toBeCloseTo(r.getAnimationDuration("run"), 10);
  }
  n.createAnimation("hold", 4, 4, 12);
  n.playAnimation("hold");
  n.update(0.1);
  expect(target.weights[4]).toBe(1);
  expect(() => n.createAnimation("bad", 0, 6, 1)).toThrow();
  expect(() => n.setAnimationFPS("run", 0)).toThrow();
});
