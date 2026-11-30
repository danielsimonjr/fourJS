import {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "@fourjs/render";
import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/index.js";

it("restores an opaque Three scene color and releases it to viewport control", () => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x47619c);
  const { root } = parseThreeObject(scene.toJSON());
  const actual = getSceneBackgroundColor(root)!;
  for (const [i, channel] of scene.background.toArray().entries())
    expect(actual[i]).toBeCloseTo(channel, 7);
  expect(actual[3]).toBe(1);
  expect(() => setSceneBackgroundColor(root, [0, NaN, 0])).toThrow(RangeError);
  expect(getSceneBackgroundColor(root)).toBe(actual);
  setSceneBackgroundColor(root, null);
  expect(getSceneBackgroundColor(root)).toBeUndefined();
});
