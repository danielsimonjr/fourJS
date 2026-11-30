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

it("accepts static rigs with skeleton-order indices and partial named animation channels", async () => {
  const staticRig = fixture
    .replace("rel skel:animationSource = </Actor/Move>", "")
    .replace('uniform token[] skel:joints = ["hip/hand", "hip"]', "");
  const x = await load(staticRig);
  expect(x.meshes[0].bindGeometry.joints![0]).toBe(1);
  x.dispose();
  const partial = await load(
    fixture.replace(
      'uniform token[] joints = ["hip/hand"]',
      'uniform token[] joints = ["unknown"]',
    ),
  );
  partial.timeline.setTime(0.5);
  expect(partial.meshes[0].geometry.positions[4]).toBe(0);
  partial.dispose();
});
it.each([
  [
    'uniform token[] joints = ["hip", "hip/hand"]',
    "uniform token[] joints = 1",
  ],
  [
    "uniform matrix4d[] restTransforms = [",
    "uniform matrix4d[] restTransforms = [",
  ],
  ["bindTransforms = [", "bindTransforms = [(1,2),"],
  ["int[] primvars:skel:jointIndices", "int[] other"],
  ["float[] primvars:skel:jointWeights", "float[] other"],
  ["jointWeights = [1, 1, 1]", "jointWeights = [1,1]"],
  ['interpolation = "vertex"', 'interpolation = "constant"'],
])("rejects malformed binding data for %s", async (before, after) => {
  const value =
    before === after
      ? fixture.replace(/(restTransforms = \[).*?\],?\n/, "$1(1,2),(3,4)]\n")
      : fixture.replace(before, after);
  await expect(load(value)).rejects.toThrow();
});

it("samples animated bones with omitted bind and rest poses", async () => {
  const scene = await load(
    fixture.replace(/^.*(?:bindTransforms|restTransforms) = .*$/gm, ""),
  );
  scene.timeline.setTime(0.5);
  expect(scene.meshes[0].skeleton!.bones[1].transform.position.y).toBe(1);
  scene.dispose();
});
