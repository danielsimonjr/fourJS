import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createColladaSceneLoader } from "@fourjs/assets";
import { instantiateCollada } from "../src/collada.js";
const xml = readFileSync(
  new URL("./fixtures/collada/posed-triangle.dae", import.meta.url),
  "utf8",
);
const load = (text = xml) =>
  createColladaSceneLoader().load(new Response(text), "pose.dae");
it("renders each skin in document coordinates with independently posed geometry and normal transforms", async () => {
  const owner = xml.match(/<node id="owner">.*?<\/node>/)![0];
  const asset = await load(
    xml.replace(owner, owner + owner.replace('id="owner"', 'id="copy"')),
  );
  const inst = instantiateCollada(asset),
    [a, b] = inst.meshes;
  expect(a.parent).toBe(inst.scene);
  expect(a.material.baseColor.slice(0, 3)).toEqual([0, 1, 0]);
  expect(a.geometry).not.toBe(b.geometry);
  expect([...a.geometry.positions]).toEqual([0, 0, 0, 2, 0, 0, 0, 1, 0]);
  const normals = () => Array.from(a.geometry.normals!.slice(0, 3));
  expect(normals()[0]).toBeCloseTo(1 / 3);
  expect(normals()[1]).toBeCloseTo(2 / 3);
  inst.morphs[0].setWeights([1]);
  expect(a.geometry.positions[3]).toBe(4);
  expect(b.geometry.positions[3]).toBe(2);
  expect(() => inst.morphs[0].setWeights([NaN])).toThrow();
  asset.nodes[0].matrix[0] = -2;
  asset.nodes[0].matrix[12] = 3;
  inst.syncTransforms();
  expect([...a.geometry.positions]).toEqual([3, 0, 0, -1, 0, 0, 3, 2, 0]);
  expect(b.geometry.positions[3]).toBe(1);
  expect(normals()[0]).toBeCloseTo(-1 / 3);
  asset.nodes[0].matrix[0] = 0;
  inst.syncTransforms();
  expect(normals()).toEqual([0, 0, 0]);
  inst.dispose();
  expect(a.geometry.disposed).toBe(true);
  expect(b.geometry.disposed).toBe(true);
});
it("regenerates missing triangle normals and honors direct skins and bind-shape fallback", async () => {
  const txt = xml
    .replace('skin source="#widen"', 'skin source="#triangle"')
    .replace("1 1 1</vcount><v>0 0 0 0 0 0", "0 1 1</vcount><v>0 0 0 0");
  const asset = await load(txt);
  const a = instantiateCollada(asset);
  expect([...a.meshes[0].geometry.normals!].slice(0, 3)).toEqual([
    Math.fround(1 / Math.sqrt(3)),
    Math.fround(1 / Math.sqrt(3)),
    Math.fround(1 / Math.sqrt(3)),
  ]);
  a.dispose();
  asset.draws[0].attributes.delete("NORMAL");
  const b = instantiateCollada(asset);
  expect([...b.meshes[0].geometry.normals!].slice(0, 3)).toEqual([0, 0, 1]);
  b.dispose();
});
