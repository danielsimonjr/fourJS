import { readFileSync } from "node:fs";
import { createVoxLoader } from "@fourjs/assets";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateVox } from "../src/index.js";
it("renders referenced voxel models with shared native buffers, layer visibility and composed matrices", async () => {
  const bytes = readFileSync(
    new URL("../../assets/tests/fixtures/vox/shared.vox", import.meta.url),
  );
  const a = await createVoxLoader().load(
    new Response(Uint8Array.from(bytes).buffer),
    "f.vox",
  );
  const instance = instantiateVox(a);
  const [m1, m2] = instance.meshes;
  expect(m1.geometry).toBe(m2.geometry);
  expect(m1.material).toBe(m2.material);
  expect(m1.material.transparent).toBe(true);
  expect(m1.geometry.drawCount).toBe(36);
  expect(m2.parent?.parent?.visible).toBe(false);
  const matrix = resolveWorldTransform(m1).elements;
  expect([...matrix.slice(12, 15)]).toEqual([11, 3, -2]);
  expect(matrix[2]).toBe(-1);
  const p = new Group();
  p.add(instance.scene);
  instance.dispose();
  expect(p.children).toHaveLength(0);
  expect(m1.geometry.disposed).toBe(true);
  expect(m2.material.disposed).toBe(true);
  const bare = instantiateVox({ ...a, nodes: [], roots: [] });
  expect(bare.meshes).toHaveLength(1);
  bare.dispose();
});
