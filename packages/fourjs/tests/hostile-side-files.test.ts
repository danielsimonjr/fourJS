/**
 * §96: hostile values in the records beside a Three Object JSON scene and in
 * a compatibility animation clip.
 */
import type { PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";

import { AnimationClip, AnimationMixer } from "../src/compat/animation.js";
import { Object3D } from "../src/compat/object3d.js";
import { Texture } from "../src/compat/texture.js";
import { parseThreeObject } from "../src/three-object.js";

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const triangle = {
  uuid: "g",
  type: "BufferGeometry",
  data: {
    attributes: {
      position: {
        itemSize: 3,
        type: "Float32Array",
        array: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
    },
  },
};

it("refuses an over-long compatibility track name before matching it", () => {
  const root = new Object3D();
  // Each "].c[" is a place the track grammar can end its first selector.
  const name = "a.b[" + "].c[".repeat(250_000) + "!";
  const clip = AnimationClip.parse({
    name: "hostile",
    tracks: [{ name, type: "vector", times: [0], values: [0, 0, 0] }],
  });
  const started = performance.now();
  expect(() => new AnimationMixer(root).clipAction(clip)).toThrow(RangeError);
  expect(performance.now() - started).toBeLessThan(1000);
  const valid = AnimationClip.parse({
    name: "valid",
    tracks: [
      { name: ".position", type: "vector", times: [0], values: [1, 2, 3] },
    ],
  });
  expect(new AnimationMixer(root).clipAction(valid)).toBeTruthy();
});

it("binds compatibility tracks only to transform channels", () => {
  const root = new Object3D();
  for (const name of [
    ".__proto__",
    ".constructor",
    ".prototype",
    ".position[__proto__]",
    ".userData.polluted",
    ".material.color",
  ]) {
    const clip = AnimationClip.parse({
      name: "c",
      tracks: [{ name, type: "vector", times: [0], values: [9, 9, 9] }],
    });
    expect(() => new AnimationMixer(root).clipAction(clip), name).toThrow(
      TypeError,
    );
  }
  expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
});

it("refuses instance morph influences that would be copied past the expansion limit", () => {
  const count = 2000;
  const scene = {
    geometries: [triangle],
    materials: [{ uuid: "m", type: "MeshBasicMaterial" }],
    object: {
      uuid: "i",
      type: "InstancedMesh",
      geometry: "g",
      material: "m",
      count,
      instanceMatrix: {
        itemSize: 16,
        type: "Float32Array",
        array: Array.from({ length: count }, () => identity).flat(),
      },
      // The geometry has no morph targets, so nothing else bounds the length.
      morphTargetInfluences: new Array<number>(20_000).fill(0),
    },
  };
  expect(() => parseThreeObject(scene)).toThrow(/expansion limit/);
  const small = parseThreeObject({
    ...scene,
    object: { ...scene.object, morphTargetInfluences: [0, 0] },
  });
  expect(small.root.children).toHaveLength(count);
  small.dispose();
});

it("reads a camera view tile from its own members only", () => {
  const record = JSON.parse(
    '{"object":{"uuid":"c","type":"PerspectiveCamera","view":{"__proto__":{"enabled":true,"fullWidth":"x","fullHeight":0,"offsetX":0,"offsetY":0,"width":0,"height":0}}}}',
  ) as { object: Record<string, unknown> };
  const asset = parseThreeObject(record);
  const camera = asset.root as PerspectiveCamera;
  // The inherited tile would have been enabled without being validated.
  expect(camera.view?.enabled).toBeFalsy();
  expect(camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
  asset.dispose();
});

it("looks up compatibility texture records by own UUID only", () => {
  const texture = new Texture({
    data: Uint8Array.of(1, 2, 3, 4),
    width: 1,
    height: 1,
  });
  texture.uuid = "constructor";
  texture.source.uuid = "toString";
  const meta = { textures: {}, images: {} };
  const record = texture.toJSON(meta);
  expect(record.uuid).toBe("constructor");
  expect(record.image).toBe("toString");
  expect(Object.keys(meta.images)).toEqual(["toString"]);
});
