import { Group, LOD } from "@fourjs/scene";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { parseThreeObject } from "../src/index.js";

const reference = recorded(import.meta.url);

it("resolves serialized LOD children and switches previously hidden levels with hysteresis", () => {
  // An r187 LOD with an ordinary child, a far level at 10 with hysteresis 0.2 and
  // a near level. `frozen` is the same LOD after an update from distance 20
  // turns the far level on and autoUpdate goes off.
  const source = reference("levels");
  const { near, far } = source;
  const asset = parseThreeObject(source.document);
  const lod = asset.root as LOD;
  const camera = new Group();
  expect(lod.levels.map((level) => level.node.id)).toEqual([near, far]);
  expect(lod.children.map((child) => child.id)).toEqual(source.children);
  expect(asset.nodes.get(far)?.visible).toBe(false);
  for (const [distance, selected] of [
    [0, near],
    [11, far],
    [9, far],
    [7, near],
  ] as const)
    expect(lod.selectForView(camera, distance)?.id).toBe(selected);
  const frozen = parseThreeObject(source.frozen).root as LOD;
  expect(frozen.selectForView(camera, 0)?.id).toBe(far);
  expect(frozen.update(camera)?.id).toBe(near);
  expect((parseThreeObject(source.frozen).root as LOD).autoUpdate).toBe(false);
  asset.dispose();
});

it("rejects LOD references outside the group's children", () => {
  expect(() =>
    parseThreeObject({
      object: {
        type: "LOD",
        uuid: "root",
        levels: [{ object: "root", distance: 0 }],
      },
    }),
  ).toThrow(/direct child/);
});
