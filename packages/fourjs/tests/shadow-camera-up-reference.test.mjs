import { expect, it } from "vitest";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import { Vector3 } from "@fourjs/math";
import { SpotLight } from "@fourjs/scene";
import { serializeScene, instantiateScene } from "@fourjs/serialization";
import { cloneSceneNode, copySceneNode } from "../src/scene-node-copy.js";
import { registerSceneNodeTypes } from "../src/scene-serializers.js";
import { parseThreeObject } from "../src/three-object.js";
import { writeThreeObject } from "../src/three-scene-writer.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);
const points = [
  [-1.25, 1.8, -3],
  [3.75, -1, 1],
  [1, 2, 3],
];

function compareTile(root, expected) {
  const out = collectSceneLights(root, createSceneLights());
  expect(out.shadowTileCount).toBe(1);
  const tile = out.shadowTileMatrices[0].elements;
  expected.forEach((v, i) => expect(tile[i]).toBeCloseTo(v, 6));
}

it.each(["DirectionalLight", "SpotLight"])(
  "retains the r187 %s shadow camera roll through target movement and JSON",
  (type) => {
    // A parented light with emitter up (1, 0, 0) and shadow camera up
    // (0.25, -0.5, 2), and its shadow matrix for each target position.
    const source = reference(type);
    const asset = parseThreeObject(source.document);
    try {
      const nativeTarget = asset.nodes.get(source.target);
      const reloaded = readByThree(
        reference,
        `${type} export`,
        writeThreeObject(asset.root),
      );
      expect(reloaded.cameraUp).toEqual([0.25, -0.5, 2]);
      expect(reloaded.up).toEqual([1, 0, 0]);
      for (const [i, point] of points.entries()) {
        nativeTarget.position.set(...point);
        for (const tile of [source.tiles[i], reloaded.tiles[i]])
          compareTile(asset.root, tile);
      }
    } finally {
      asset.dispose();
    }
  },
);

it("keeps imported point shadow camera metadata while all six atlas directions stay fixed", () => {
  // An r187 PointLight that casts shadows, with shadow camera up (0.5, -1, 2).
  const source = reference("PointLight");
  const asset = parseThreeObject(source);
  try {
    const output = readByThree(
      reference,
      "PointLight export",
      writeThreeObject(asset.root),
    );
    expect(output).toEqual([0.5, -1, 2]);
    const before = collectSceneLights(asset.root, createSceneLights());
    expect(before.shadowTileCount).toBe(6);
    asset.root.shadow.cameraUp.set(1, 1, 1);
    const after = collectSceneLights(asset.root, createSceneLights());
    expect(after.shadowTileMatrices.slice(0, 6).map((m) => m.elements)).toEqual(
      before.shadowTileMatrices.slice(0, 6).map((m) => m.elements),
    );
  } finally {
    asset.dispose();
  }
});

it("preserves native spot camera up without sharing it through copies or serialization", () => {
  const source = new SpotLight();
  source.shadow.cameraUp = new Vector3(0.5, -0.25, 2);
  const clone = cloneSceneNode(source);
  const io = registerSceneNodeTypes();
  const loaded = instantiateScene(
    serializeScene(source, io.components, io.write),
    io.components,
    io.read,
  );
  for (const light of [clone, loaded]) {
    expect(light.shadow.cameraUp).not.toBe(source.shadow.cameraUp);
    expect(light.shadow.cameraUp.toArray()).toEqual([0.5, -0.25, 2]);
  }
  copySceneNode(clone, new SpotLight());
  expect(clone.shadow.cameraUp).toBeUndefined();
});

it("rejects malformed Three shadow-camera up data on import and export", () => {
  const json = reference("SpotLight with shadow bias");
  json.object.shadow.camera.up = [0, Infinity, 1];
  expect(() => parseThreeObject(json)).toThrow(/numeric/);
  const native = new SpotLight();
  native.shadow.cameraUp = new Vector3(NaN, 0, 1);
  expect(() => writeThreeObject(native)).toThrow(/finite/);
});
