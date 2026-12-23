import { it, expect } from "vitest";
import { LOD, Group } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("queries thresholds with independent per-camera hysteresis, without updating either selection", () => {
  const r187 = recording.inOrder("queries thresholds with independent");

  const lod = new LOD(),
    levels = [new Group(), new Group(), new Group()];
  for (const [i, [threshold, hysteresis]] of [
    [0, 0],
    [10, 0.2],
    [20, 0.25],
  ].entries()) {
    lod.addLevel(levels[i], threshold, hysteresis);
  }
  const eyes = [new Group(), new Group()];
  for (const [i, z] of [22, 12].entries()) {
    eyes[i].transform.position.z = z;
    lod.update(eyes[i]);
  }
  for (const d of [0, 7.99, 8, 9, 10, 14.99, 15, 16, 20, 25]) {
    for (const [i, eye] of eyes.entries()) {
      expect(lod.levelAtDistance(d, eye)).toBe(levels[r187("findIndex")]);
    }
    expect(lod.levelAtDistance(d)).toBe(lod.levelAtDistance(d, eyes[1]));
  }
  expect(lod.getCurrentLevel(eyes[0])).toBe(2);
  expect(lod.getCurrentLevel(eyes[1])).toBe(1);
  lod.autoUpdate = false;
  lod.initialLevel = levels[2];
  expect(lod.levelAtDistance(15, new Group())).toBe(levels[2]);
});
