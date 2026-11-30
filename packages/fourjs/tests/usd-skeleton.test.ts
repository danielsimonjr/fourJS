import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
const fixture = await readFile(
  new URL("./fixtures/usd/rig.usda", import.meta.url),
  "utf8",
);
const load = async (text: string) =>
  instantiateUsd(await createUsdLoader().load(new Response(text), "rig.usda"));
it("reproduces the points independently deformed by UsdSkel at frame 12", async () => {
  const s = await load(fixture),
    mesh = s.meshes[0];
  expect(mesh.skeleton!.bones.map((b) => b.name)).toEqual(["hip", "hand"]);
  expect(mesh.skinningMode).toBe("cpu");
  expect([...mesh.bindGeometry.joints!]).toEqual([
    0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
  ]);
  s.timeline.setTime(0.5);
  expect([...mesh.geometry.positions]).toEqual([0, 0, 0, 1, 1, 0, 0, 2, 0]);
  s.timeline.setTime(1);
  expect(mesh.geometry.positions[4]).toBe(2);
  const original = mesh.bindGeometry,
    posed = mesh.geometry;
  s.dispose();
  expect(original.disposed).toBe(true);
  expect(posed.disposed).toBe(true);
});
it("supports a rigid constant primvar binding and alternate geometry bind frame", async () => {
  const altered = fixture
    .replaceAll('interpolation = "vertex"', 'interpolation = "constant"')
    .replace("jointIndices = [1, 0, 0]", "jointIndices = [0]")
    .replace("jointWeights = [1, 1, 1]", "jointWeights = [1]")
    .replace(/(geomBindTransform = .*?)\(0, 0, 0, 1\)/, "$1(0, 0, 1, 1)");
  const s = await load(altered);
  s.timeline.setTime(0.5);
  expect([...s.meshes[0].geometry.positions]).toEqual([
    0, 1, 1, 1, 1, 1, 0, 2, 1,
  ]);
  s.dispose();
});
it.each([
  ["</Actor/Move>", "</Actor/Missing>"],
  ['joints = ["hip", "hip/hand"]', 'joints = ["hip","hip"]'],
  ["</Actor/Rig>", "</Actor/Missing>"],
  ["jointIndices = [1, 0, 0]", "jointIndices = [3,0,0]"],
  ["jointWeights = [1, 1, 1]", "jointWeights=[0,1,1]"],
  ["elementSize = 1", "elementSize=0"],
  ["rotations = [(1, 0, 0, 0)]", "rotations = []"],
])("rejects invalid rig or skin %s", async (a, b) => {
  await expect(load(fixture.replace(a, b))).rejects.toThrow();
});
