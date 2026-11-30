import { it, expect } from "vitest";
import * as three from "three";
import { LOD, Group } from "../src/index.js";

it("queries thresholds with independent per-camera hysteresis, without updating either selection", () => {
  const lod = new LOD(),
    levels = [new Group(), new Group(), new Group()];
  const refs = [new three.LOD(), new three.LOD()];
  for (const [i, [threshold, hysteresis]] of [
    [0, 0],
    [10, 0.2],
    [20, 0.25],
  ].entries()) {
    lod.addLevel(levels[i], threshold, hysteresis);
    for (const ref of refs)
      ref.addLevel(new three.Group(), threshold, hysteresis);
  }
  const eyes = [new Group(), new Group()];
  for (const [i, z] of [22, 12].entries()) {
    eyes[i].transform.position.z = z;
    lod.update(eyes[i]);
    const camera = new three.PerspectiveCamera();
    camera.position.z = z;
    camera.updateMatrixWorld();
    refs[i].update(camera);
  }
  for (const d of [0, 7.99, 8, 9, 10, 14.99, 15, 16, 20, 25]) {
    for (const [i, eye] of eyes.entries()) {
      const ref = refs[i],
        node = ref.getObjectForDistance(d);
      expect(lod.levelAtDistance(d, eye)).toBe(
        levels[ref.levels.findIndex((level) => level.object === node)],
      );
    }
    expect(lod.levelAtDistance(d)).toBe(lod.levelAtDistance(d, eyes[1]));
  }
  expect(lod.getCurrentLevel(eyes[0])).toBe(2);
  expect(lod.getCurrentLevel(eyes[1])).toBe(1);
  lod.autoUpdate = false;
  lod.initialLevel = levels[2];
  expect(lod.levelAtDistance(15, new Group())).toBe(levels[2]);
});
