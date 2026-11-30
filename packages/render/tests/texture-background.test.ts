import { Matrix3 } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  Texture,
  getSceneTextureBackground,
  setSceneTextureBackground,
} from "../src/index.js";

it("copies authored UVs, validates sampler state and releases background ownership", () => {
  const root = new Group(),
    map = new Texture({ width: 1, height: 1 });
  const matrix = new Matrix3().set(2, 0, 3, 0, 1, -1, 0, 0, 1);
  expect(getSceneTextureBackground(root)).toBeUndefined();
  setSceneTextureBackground(root, map, { matrix });
  matrix.identity();
  const state = getSceneTextureBackground(root)!;
  expect(state.transform.elements[12]).toBe(3);
  expect(() =>
    setSceneTextureBackground(root, map, { intensity: -1 }),
  ).toThrow();
  expect(() =>
    setSceneTextureBackground(root, map, {
      matrix: new Matrix3().set(1, 0, 0, 0, 1, 0, 1, 0, 1),
    }),
  ).toThrow();
  expect(getSceneTextureBackground(root)).toBe(state);
  setSceneTextureBackground(root, null);
  expect(map.disposed).toBe(false);
  setSceneTextureBackground(root, map);
  map.source = { width: 1, height: 1, dimension: "cube" };
  expect(getSceneTextureBackground(root)).toBeUndefined();
  expect(() => setSceneTextureBackground(root, map)).toThrow();
  map.source = { width: 1, height: 1 };
  map.dispose();
  expect(getSceneTextureBackground(root)).toBeUndefined();
});
