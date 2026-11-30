import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
const text = await readFile(
  new URL("./fixtures/usd/subsets.usda", import.meta.url),
  "utf8",
);
async function assemble(input: string) {
  return instantiateUsd(
    await createUsdLoader().load(new Response(input), "scene.usda"),
  );
}
it("binds a material to each face set and preserves unassigned faces and holes", async () => {
  const scene = await assemble(text);
  expect(scene.meshes.map((m) => Array.from(m.material.baseColor))).toEqual([
    [0.5, 0.5, 0.5, 1],
    [1, 0, 0, 1],
  ]);
  expect(scene.meshes.map((m) => Array.from(m.geometry.positions))).toEqual([
    [0, 0, 0, 1, 0, 0, 1, 1, 0],
    [0, 0, 0, 1, 1, 0, 0, 1, 0],
  ]);
  scene.dispose();
});
it("honors a stronger binding on the mesh and ignores non-material subsets", async () => {
  for (const input of [
    text.replace(
      "</World/Grey>",
      '</World/Grey> (bindMaterialAs="strongerThanDescendants")',
    ),
    text.replace('"materialBind"', '"lod"'),
    text.replace('"face"', '"point"'),
  ]) {
    const s = await assemble(input);
    expect(s.meshes).toHaveLength(1);
    expect(s.meshes[0].geometry.positions).toHaveLength(18);
    s.dispose();
  }
});
it.each(["[3]", "[1,1]"])(
  "rejects invalid subset indices %s",
  async (indices) => {
    await expect(
      assemble(text.replace("indices = [1]", "indices = " + indices)),
    ).rejects.toThrow("subset");
  },
);
