import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "../src/index.js";

it("stores each root's opaque linear clear independently and snapshots caller-owned values", () => {
  const root = new Group(),
    other = new Group(),
    rgb: [number, number, number] = [0.2, 0.5, 1.5];
  setSceneBackgroundColor(other, null);
  expect(getSceneBackgroundColor(root)).toBeUndefined();
  setSceneBackgroundColor(root, rgb);
  rgb[1] = 0;
  expect(getSceneBackgroundColor(root)).toEqual([0.2, 0.5, 1.5, 1]);
  expect(getSceneBackgroundColor(other)).toBeUndefined();
  expect(() => setSceneBackgroundColor(root, [1, -0.1, 1])).toThrow();
  expect(() => setSceneBackgroundColor(root, [1, NaN, 1])).toThrow();
  expect(getSceneBackgroundColor(root)).toEqual([0.2, 0.5, 1.5, 1]);
  setSceneBackgroundColor(root, null);
  expect(getSceneBackgroundColor(root)).toBeUndefined();
});
