import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { instantiateBvh } from "../src/bvh.js";

it("adds animated child translation to its rest offset and binds duplicate bone names independently", () => {
  const asset = parseBvh(`HIERARCHY ROOT A { OFFSET 1 2 3 CHANNELS 1 Yposition
    JOINT A { OFFSET 7 8 9 CHANNELS 3 Zrotation Xposition Xrotation
    JOINT Rest { OFFSET 2 0 0 CHANNELS 0 End Site { OFFSET 0 1 0 } } } }
    MOTION Frames: 2 Frame Time: 0.25
    0 0 0 0
    4 90 6 90`);
  const { skeleton, clip } = instantiateBvh(asset);
  const [root, child, rest, end] = skeleton.bones;
  expect(end.parent).toBe(rest);
  const mixer = new AnimationMixer(skeleton);
  mixer.play(clip).seek(0.25);
  expect(root.transform.position.toArray()).toEqual([1, 6, 3]);
  expect(child.transform.position.toArray()).toEqual([13, 8, 9]);
  child.transform.rotation.toArray().forEach((n) => expect(n).toBeCloseTo(0.5));
  expect(rest.transform.position.toArray()).toEqual([2, 0, 0]);
  expect(end.transform.position.toArray()).toEqual([0, 1, 0]);
  mixer.seek(0.125);
  expect(child.transform.position.x).toBe(10);
});

it("holds a static capture for the full frame interval without allocating per-frame keys", () => {
  const asset = parseBvh(
    "HIERARCHY ROOT Still { OFFSET 1 2 3 CHANNELS 0 } MOTION Frames: 9000000 Frame Time: .5",
  );
  const { clip, skeleton } = instantiateBvh(asset);
  expect(clip.duration).toBe(4499999.5);
  new AnimationMixer(skeleton).play(clip).seek(200);
  expect(skeleton.bones[0].transform.position.toArray()).toEqual([1, 2, 3]);
});
