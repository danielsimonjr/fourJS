import { expect, it } from "vitest";
import { createBvhLoader, parseBvh } from "../src/bvh.js";

const input =
  "HIERARCHY ROOT rig:Hip { OFFSET 1 2 3 CHANNELS 2 Yrotation Xposition JOINT Tip { OFFSET 0 4 0 CHANNELS 0 End Site { OFFSET 0 1 0 } } } MOTION Frames : 2 Frame Time : .5 90 1 180 2";

it("preserves declared samples, preorder parent indices, offsets, end sites and frame interval", async () => {
  const asset = await createBvhLoader().load(new Response(input), "rig.bvh");
  expect(asset.joints.map((j) => [j.name, j.parent, j.channelOffset])).toEqual([
    ["rig:Hip", null, 0],
    ["Tip", 0, 2],
    ["ENDSITE", 1, 2],
  ]);
  expect(asset.joints[0].channels).toEqual(["Yrotation", "Xposition"]);
  expect(asset.joints[2].endSite).toBe(true);
  expect(asset.joints[1].offset).toEqual([0, 4, 0]);
  expect(Array.from(asset.samples)).toEqual([90, 1, 180, 2]);
  expect(asset.frameTime).toBe(0.5);
});
it.each([
  ["HIERARCHY", "BAD"],
  ["rig:Hip", "}"],
  ["OFFSET 1", "OFFSET NaN"],
  ["CHANNELS 2", "CHANNELS 7"],
  ["Xposition", "Yrotation"],
  ["Yrotation", "Yscale"],
  ["End Site", "End Joint"],
  ["0 1 0 }", "0 1 0 JOINT A {} }"],
  ["JOINT Tip", "UNKNOWN Tip"],
  ["Frames :", "Count:"],
  ["Frames : 2", "Frames: 2.5"],
  ["Frames : 2", "Frames: 2000000000"],
  [".5", "0"],
  ["90 1 180 2", "90 1 180 Infinity"],
  ["90 1 180 2", "90 1 180"],
  ["90 1 180 2", "90 1 180 2 3"],
  [" MOTION Frames : 2 Frame Time : .5 90 1 180 2", ""],
])("rejects malformed BVH %s → %s", (a, b) =>
  expect(() => parseBvh(input.replace(a, b))).toThrow(),
);
it("respects the file limit before decoding", async () => {
  expect(() => createBvhLoader({ maximumBytes: 0 })).toThrow(RangeError);
  await expect(
    createBvhLoader({ maximumBytes: 8 }).load(new Response(input), "large.bvh"),
  ).rejects.toThrow("maximum");
});
