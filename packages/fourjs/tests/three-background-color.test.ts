import {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "@fourjs/render";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { parseThreeObject } from "../src/index.js";

const reference = recorded(import.meta.url);

it("restores an opaque Three scene color and releases it to viewport control", () => {
  // A three r187 Scene with background new Color(0x47619c), and its linear channels.
  const { document, color } = reference("scene");
  const { root } = parseThreeObject(document);
  const actual = getSceneBackgroundColor(root)!;
  for (const [i, channel] of color.entries())
    expect(actual[i]).toBeCloseTo(channel, 7);
  expect(actual[3]).toBe(1);
  expect(() => setSceneBackgroundColor(root, [0, NaN, 0])).toThrow(RangeError);
  expect(getSceneBackgroundColor(root)).toBe(actual);
  setSceneBackgroundColor(root, null);
  expect(getSceneBackgroundColor(root)).toBeUndefined();
});
