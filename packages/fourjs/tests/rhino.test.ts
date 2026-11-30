import { readFileSync } from "node:fs";
import rhino3dm from "rhino3dm";
import { createRhinoLoader } from "@fourjs/assets";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateRhino } from "../src/rhino.js";

it("builds native point and surface draws from an actual 3DM and releases them", async () => {
  const bytes = Uint8Array.from(
    readFileSync(
      new URL("../../assets/tests/fixtures/rhino/cached.3dm", import.meta.url),
    ),
  ).buffer;
  const asset = await createRhinoLoader(await rhino3dm()).load(
    new Response(bytes),
    "scene.3dm",
  );
  const instance = instantiateRhino(asset);
  const root = new Group();
  root.add(instance.scene);
  expect(instance.scene.children[0].name).toBe("Design");
  expect(instance.meshes.map((m) => m.geometry.mode)).toEqual([
    "triangles",
    "points",
    "triangles",
    "triangles",
    "points",
  ]);
  expect(instance.meshes[0].material).toBeInstanceOf(StandardMaterial);
  expect(instance.meshes[1].material).toBeInstanceOf(UnlitMaterial);
  expect(instance.meshes[1].material.vertexColors).toBe(true);
  expect(instance.meshes[4].material.vertexColors).toBe(false);
  expect(instance.meshes[2].geometry.indices).toEqual(
    instance.meshes[0].geometry.indices,
  );
  instance.dispose();
  expect(root.children).toHaveLength(0);
  for (const m of instance.meshes) {
    expect(m.geometry.disposed).toBe(true);
    expect(m.material.disposed).toBe(true);
  }
});
it("honors object and ancestor layer visibility and gives unlayered objects a root", () => {
  const obj = {
    id: "object",
    name: "object",
    layerIndex: 7,
    visible: false,
    color: [1, 1, 1, 1] as const,
    primitives: [
      {
        mode: "triangles" as const,
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      },
    ],
  };
  const instance = instantiateRhino({
    layers: [
      { id: "B", parentId: "A", index: 7, name: "inner", visible: true },
      { id: "A", parentId: "", index: 2, name: "outer", visible: false },
    ],
    objects: [obj, { ...obj, layerIndex: -1 }],
    skipped: [],
  });
  expect(instance.scene.children[0].visible).toBe(false);
  expect(instance.scene.children[0].children[0].children[0].visible).toBe(
    false,
  );
  expect(instance.scene.children[1].name).toBe("object");
  expect(instance.meshes[0].geometry.normals).toHaveLength(9);
  instance.dispose();
});
