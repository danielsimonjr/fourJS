import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { Texture, setCubeBackground, getCubeBackground } from "../src/index.js";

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
