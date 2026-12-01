import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  Texture,
  getCubeBackground,
  setCubeBackground,
  getEnvironmentIntensity,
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

it("validates and inverts authored environment orientation", () => {
  const root = new Group(),
    cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  setEnvironmentLight(root, cube, 1, { x: 0, y: Math.PI, z: 0 });
  expect(getEnvironmentLight(root)?.orientation?.[1]).toBeCloseTo(-1);
  expect(() =>
    setEnvironmentLight(root, cube, 1, { x: NaN, y: 0, z: 0 }),
  ).toThrow(/rotation/);
  cube.dispose();
});

it("retains untextured strength and the previous settings when a change fails", () => {
  const root = new Group(),
    cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  try {
    expect(getEnvironmentIntensity(root)).toBe(1);
    setEnvironmentLight(root, null, 0);
    expect(getEnvironmentIntensity(root)).toBe(0);
    expect(() => setEnvironmentLight(root, null, NaN)).toThrow(/intensity/);
    expect(getEnvironmentIntensity(root)).toBe(0);
    setEnvironmentLight(root, cube, 1.6);
    expect(getEnvironmentIntensity(root)).toBe(1.6);
    setEnvironmentLight(root, null);
    expect(getEnvironmentIntensity(root)).toBe(1);
  } finally {
    cube.dispose();
  }
});
