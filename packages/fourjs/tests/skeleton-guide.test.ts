import { AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { instantiateBvh } from "../src/bvh.js";
import { expect, it } from "vitest";
import { Bone, Group, Skeleton } from "@fourjs/scene";
import { SkeletonGuide } from "../src/index.js";
it("draws an animated joint through grouping nodes relative to an independently transformed guide", () => {
  const root = new Bone(),
    intermediate = new Group(),
    tip = new Bone(),
    sibling = new Bone();
  root.transform.position.x = 10;
  intermediate.transform.position.y = 2;
  tip.transform.position.z = 3;
  root.add(intermediate);
  intermediate.add(tip);
  const guide = new SkeletonGuide(new Skeleton([tip, sibling, root]));
  const holder = new Group();
  holder.transform.position.x = 6;
  holder.transform.scale.set(2, 2, 2);
  holder.add(guide);
  guide.updatePose();
  expect([...guide.geometry.positions]).toEqual([2, 1, 1.5, -3, 0, 0, 2, 0, 0]);
  expect([...guide.geometry.indices!]).toEqual([2, 0]);
  const version = guide.geometry.version;
  guide.updatePose();
  expect(guide.geometry.version).toBe(version);
  tip.transform.position.set(0, 0, 4);
  guide.updatePose();
  expect(guide.geometry.positions[2]).toBe(2);
  sibling.add(intermediate);
  guide.updatePose();
  expect([...guide.geometry.indices!]).toEqual([1, 0]);
  guide.dispose();
  expect(guide.geometry.disposed).toBe(true);
  expect(guide.material.disposed).toBe(true);
});
it("supports a disconnected joint and rejects singular guide coordinates without mutating geometry", () => {
  const guide = new SkeletonGuide(new Skeleton([new Bone()]));
  expect(guide.geometry.indices?.length).toBe(0);
  const version = guide.geometry.version;
  guide.transform.scale.set(1, 0, 1);
  expect(() => guide.updatePose()).toThrow(RangeError);
  expect(guide.geometry.version).toBe(version);
});
it("follows rotational BVH animation sampled by the native mixer", () => {
  const { skeleton, clip } = instantiateBvh(
    parseBvh(
      "HIERARCHY ROOT R { OFFSET 0 0 0 CHANNELS 1 Zrotation End Site { OFFSET 2 0 0 } } MOTION Frames: 2 Frame Time: 1 0 90",
    ),
  );
  const guide = new SkeletonGuide(skeleton);
  new AnimationMixer(skeleton).play(clip).seek(0.5);
  guide.updatePose();
  expect(guide.geometry.positions[3]).toBeCloseTo(Math.SQRT2);
  expect(guide.geometry.positions[4]).toBeCloseTo(Math.SQRT2);
});
