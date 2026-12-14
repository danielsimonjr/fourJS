import { it, expect } from "vitest";
import { SpriteAtlas } from "../src/index.js";
const sheet = { width: 8, height: 4 };
const frame = { x: 0, y: 0, width: 4, height: 4 };
it("retains frozen named frames and permits sub-texel insets", () => {
  const item = { ...frame, x: 0.5 };
  const atlas = new SpriteAtlas(sheet, { a: item, b: { ...frame, x: 4 } });
  item.x = 7;
  expect(atlas.get("a").x).toBe(0.5);
  expect(Object.isFrozen(atlas.get("a"))).toBe(true);
  expect(atlas.get("b").x).toBe(4);
  expect(() => atlas.get("constructor")).toThrow(RangeError);
});
it("rejects invalid sheets and out-of-bounds regions", () => {
  for (const patch of [
    { width: 0 },
    { height: -1 },
    { width: 0.1 },
    { height: NaN },
  ])
    expect(() => new SpriteAtlas({ ...sheet, ...patch }, {})).toThrow(
      RangeError,
    );
  for (const patch of [
    { width: 0 },
    { height: -1 },
    { x: 5 },
    { y: 2 },
    { x: -1 },
    { y: -1 },
    { x: NaN },
  ])
    expect(() => new SpriteAtlas(sheet, { a: { ...frame, ...patch } })).toThrow(
      RangeError,
    );
  expect(() => new SpriteAtlas(sheet, { "": frame })).toThrow(RangeError);
});
