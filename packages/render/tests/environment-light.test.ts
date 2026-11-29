import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  Texture,
  getCubeBackground,
  setCubeBackground,
  getEnvironmentLight,
  setEnvironmentLight,
} from "../src/index.js";

it("controls environment radiance independently of the background and texture lifetime", () => {
  const root = new Group();
  const cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  const other = new Texture({ width: 1, height: 1 });
  setCubeBackground(root, cube);
  expect(getEnvironmentLight(root)).toBeUndefined();
  expect(() => setEnvironmentLight(root, other)).toThrow(/cube/);
  for (const intensity of [-1, NaN, Infinity])
    expect(() => setEnvironmentLight(root, cube, intensity)).toThrow(
      /intensity/,
    );
  setEnvironmentLight(root, cube, 2);
  expect(getEnvironmentLight(root)).toEqual({ texture: cube, intensity: 2 });
  setEnvironmentLight(root, null);
  expect(getEnvironmentLight(root)).toBeUndefined();
  expect(getCubeBackground(root)).toBe(cube);
  setEnvironmentLight(root, cube);
  cube.source = { width: 1, height: 1 };
  expect(getEnvironmentLight(root)).toBeUndefined();
  cube.source = { width: 1, height: 1, dimension: "cube" };
  expect(getEnvironmentLight(root)?.intensity).toBe(1);
  cube.dispose();
  expect(getEnvironmentLight(root)).toBeUndefined();
});
