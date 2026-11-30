import { expect, it } from "vitest";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "@fourjs/assets";
import { resolveWorldTransform } from "@fourjs/scene";
import { instantiateGltf } from "../src/gltf.ts";

it("matches r187 root membership, descendant world positions and independent edits across scenes", async () => {
  const document = {
    asset: { version: "2.0" },
    scenes: [{ nodes: [0, 2] }, { nodes: [0, 3] }, { nodes: [0] }],
    scene: 1,
    nodes: [
      { name: "shared", children: [1], translation: [1, 0, 0] },
      { name: "tip", translation: [3, 0, 0] },
      { name: "onlyFirst" },
      { name: "onlySecond" },
    ],
  };
  const ref = await new GLTFLoader().parseAsync(JSON.stringify(document), "");
  const asset = await createGltfLoader().load(
    Response.json(document),
    "shared.gltf",
  );
  expect(() => instantiateGltf(asset, { maximumSceneCopies: 3 })).toThrow(
    /exceed maximumSceneCopies/,
  );
  expect(() => instantiateGltf(asset, { maximumSceneCopies: -1 })).toThrow(
    /nonnegative/,
  );
  const native = instantiateGltf(asset, { maximumSceneCopies: 4 });
  expect(native.scene.children[0]).toBe(native.nodes[0]);
  for (const [i, scene] of native.scenes.entries()) {
    expect(scene.children.map((node) => node.name)).toEqual(
      ref.scenes[i].children.map((node) => node.name),
    );
    scene.children[0].transform.position.x = i + 7;
    ref.scenes[i].children[0].position.x = i + 7;
  }
  for (const [i, scene] of native.scenes.entries()) {
    ref.scenes[i].updateMatrixWorld(true);
    expect(
      resolveWorldTransform(scene.children[0].children[0]).elements[12],
    ).toBe(ref.scenes[i].children[0].children[0].matrixWorld.elements[12]);
  }
  expect(() => native.getSceneAnimationTarget(3)).toThrow(RangeError);
  asset.dispose();
});
