import { expect, it } from "vitest";
import { AnimationClip, AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { Group, SkeletonRetarget } from "@fourjs/scene";
import { bakeRetargetClip, instantiateBvh } from "../src/index.js";

function makeRig(length: number) {
  return instantiateBvh(
    parseBvh(`HIERARCHY ROOT Hip { OFFSET 0 0 0 CHANNELS 2 Xposition Zrotation
 JOINT Wrist { OFFSET ${length} 0 0 CHANNELS 0 End Site { OFFSET 0 1 0 } } }
 MOTION Frames: 2 Frame Time: 1 0 0 2 90`),
  );
}

it("plays baked motion like live retargeting and leaves the input poses alone", () => {
  const a = makeRig(1),
    b = makeRig(3),
    playback = makeRig(3);
  const sourceSpace = new Group(),
    targetSpace = new Group();
  sourceSpace.add(a.root);
  targetSpace.add(b.root);
  targetSpace.transform.scale.set(2, 3, 1);
  const opts = {
    fps: 2.5,
    sourceSpace,
    targetSpace,
    translationJoint: 0,
    translationScale: 2,
    joints: [[0, 0]] as const,
  };
  const baked = bakeRetargetClip(a.skeleton, b.skeleton, a.clip, opts);
  expect(a.root.transform.position.x).toBe(0);
  expect(b.root.transform.rotation.w).toBe(1);
  expect(baked.tracks.map((track) => track.path)).toEqual([
    "bones.0.transform.rotation",
    "bones.0.transform.position",
  ]);
  const live = new SkeletonRetarget(a.skeleton, b.skeleton, opts);
  const source = new AnimationMixer(a.skeleton).play(a.clip);
  const played = new AnimationMixer(playback.skeleton).play(baked);
  for (const time of [0, 0.4, 0.8, 1]) {
    source.seek(time);
    live.update();
    played.seek(time);
    expect(playback.root.transform.position.x).toBeCloseTo(
      b.root.transform.position.x,
    );
    expect(
      Math.abs(playback.root.transform.rotation.dot(b.root.transform.rotation)),
    ).toBeCloseTo(1);
  }
});

it("bakes a single pose, preserves markers and bounds sampling", () => {
  const a = makeRig(1),
    b = makeRig(2);
  const still = new AnimationClip({
    name: "pose",
    duration: 0,
    tracks: [],
    events: [{ time: 0, name: "start" }],
  });
  const baked = bakeRetargetClip(a.skeleton, b.skeleton, still);
  expect(baked.duration).toBe(0);
  expect(baked.events).toEqual(still.events);
  expect(baked.tracks.length).toBeGreaterThan(0);
  expect(() =>
    bakeRetargetClip(a.skeleton, b.skeleton, a.clip, { fps: 0 }),
  ).toThrow(RangeError);
  expect(() =>
    bakeRetargetClip(a.skeleton, b.skeleton, a.clip, { maxKeys: 1 }),
  ).toThrow(/budget/);
});
