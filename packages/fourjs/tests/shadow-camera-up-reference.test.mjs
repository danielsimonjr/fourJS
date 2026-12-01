import { expect, it } from "vitest";
import * as THREE from "three";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import { Vector3 } from "@fourjs/math";
import { SpotLight } from "@fourjs/scene";
import { serializeScene, instantiateScene } from "@fourjs/serialization";
import { cloneSceneNode, copySceneNode } from "../src/scene-node-copy.js";
import { registerSceneNodeTypes } from "../src/scene-serializers.js";
import { parseThreeObject } from "../src/three-object.js";
import { writeThreeObject } from "../src/three-scene-writer.js";

function compareTile(root, expected) {
  const out = collectSceneLights(root, createSceneLights());
  expect(out.shadowTileCount).toBe(1);
  const tile = out.shadowTileMatrices[0].elements;
  expected.elements.forEach((v, i) => expect(tile[i]).toBeCloseTo(v, 6));
}

it.each([THREE.DirectionalLight, THREE.SpotLight])(
  "retains the r187 %p shadow camera roll through target movement and JSON",
  (Light) => {
    const scene = new THREE.Scene();
    const emitter = new Light();
    const parent = new THREE.Group();
    parent.position.set(-0.2, 1.1, 1);
    parent.rotation.y = 0.25;
    parent.add(emitter);
    scene.add(parent, emitter.target);
    emitter.castShadow = true;
    emitter.position.set(3, 2, 4);
    emitter.up.set(1, 0, 0);
    const camera = emitter.shadow.camera;
    camera.up.set(0.25, -0.5, 2);
    if (emitter.isSpotLight) {
      emitter.angle = 0.52;
      emitter.distance = 17;
      emitter.shadow.focus = 0.85;
    }
    scene.updateMatrixWorld(true);
    const asset = parseThreeObject(scene.toJSON());
    try {
      const nativeTarget = asset.nodes.get(emitter.target.uuid);
      const exported = new THREE.ObjectLoader().parse(
        writeThreeObject(asset.root),
      );
      const reloaded = exported.getObjectByProperty("type", emitter.type);
      expect(reloaded.shadow.camera.up.toArray()).toEqual(camera.up.toArray());
      expect(reloaded.up.toArray()).toEqual(emitter.up.toArray());
      for (const point of [
        [-1.25, 1.8, -3],
        [3.75, -1, 1],
        [1, 2, 3],
      ]) {
        emitter.target.position.set(...point);
        nativeTarget.position.set(...point);
        reloaded.target.position.set(...point);
        scene.updateMatrixWorld(true);
        exported.updateMatrixWorld(true);
        emitter.shadow.updateMatrices(emitter);
        reloaded.shadow.updateMatrices(reloaded);
        for (const lens of [camera, reloaded.shadow.camera]) {
          compareTile(
            asset.root,
            new THREE.Matrix4().multiplyMatrices(
              lens.projectionMatrix,
              lens.matrixWorldInverse,
            ),
          );
        }
      }
    } finally {
      asset.dispose();
    }
  },
);

it("keeps imported point shadow camera metadata while all six atlas directions stay fixed", () => {
  const source = new THREE.PointLight();
  source.castShadow = true;
  source.shadow.camera.up.set(0.5, -1, 2);
  const asset = parseThreeObject(source.toJSON());
  try {
    const output = new THREE.ObjectLoader().parse(writeThreeObject(asset.root));
    expect(output.shadow.camera.up.toArray()).toEqual(
      source.shadow.camera.up.toArray(),
    );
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
  const source = new THREE.SpotLight();
  source.shadow.bias = 0.02;
  const json = source.toJSON();
  json.object.shadow.camera.up = [0, Infinity, 1];
  expect(() => parseThreeObject(json)).toThrow(/numeric/);
  const native = new SpotLight();
  native.shadow.cameraUp = new Vector3(NaN, 0, 1);
  expect(() => writeThreeObject(native)).toThrow(/finite/);
});
