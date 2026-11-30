import { Matrix4 } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  Texture,
  setCubeBackground,
  getCubeBackground,
  getCubeBackgroundSettings,
} from "../src/index.js";

it("assigns a nonowned cube background and ignores disposed or repurposed resources", () => {
  const node = new Group(),
    texture = new Texture({ width: 1, height: 1 });
  expect(getCubeBackground(node)).toBeUndefined();
  expect(() => setCubeBackground(node, texture)).toThrow(/cube texture/);
  texture.source = { width: 1, height: 1, dimension: "cube" };
  setCubeBackground(node, texture);
  expect(getCubeBackground(node)).toBe(texture);
  texture.source = { width: 2, height: 2 };
  expect(getCubeBackground(node)).toBeUndefined();
  texture.source = { width: 1, height: 1, dimension: "cube" };
  setCubeBackground(node, null);
  expect(texture.disposed).toBe(false);
  expect(getCubeBackground(node)).toBeUndefined();
  setCubeBackground(node, texture);
  texture.dispose();
  expect(getCubeBackground(node)).toBeUndefined();
});

it("preserves per-root controls on shared cubes and rejects invalid settings atomically", () => {
  const a = new Group(),
    b = new Group(),
    cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  const rotation = { x: 0, y: Math.PI / 2, z: 0 };
  setCubeBackground(a, cube, { intensity: 3, blurriness: 0.5, rotation });
  setCubeBackground(b, cube);
  const state = getCubeBackgroundSettings(a)!;
  expect(state.intensity).toBe(3);
  expect(state.blurriness).toBe(0.5);
  const world = new Matrix4();
  expect(getCubeBackgroundSettings(b)!.cameraMatrix(world)).toBe(world);
  rotation.y = 0;
  expect(state.cameraMatrix(world).elements[8]).toBeCloseTo(-1);
  for (const options of [
    { intensity: -1 },
    { intensity: Infinity },
    { blurriness: NaN },
    { blurriness: -0.1 },
    { blurriness: 1.1 },
    { rotation: { ...rotation, x: NaN } },
    { rotation: { ...rotation, order: "ABC" as "XYZ" } },
  ]) {
    expect(() => setCubeBackground(a, cube, options)).toThrow(RangeError);
    expect(getCubeBackgroundSettings(a)).toBe(state);
  }
});
