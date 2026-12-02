import { describe, expect, it } from "vitest";
import { buildGlyphAtlas, createSdfGlyphAtlas } from "../src/index.js";

describe("single-channel glyph distances", () => {
  const layout = buildGlyphAtlas();

  it("saturates signed distances, encodes the contour and preserves all glyph metrics", () => {
    const field = new Float32Array(layout.width * layout.height);
    field.set([-10, -2, -1, 0, 1, 2, 10]);
    const atlas = createSdfGlyphAtlas(layout, field, 2);
    expect([...atlas.data.slice(0, 28)].filter((_, i) => i % 4 === 3)).toEqual([
      0, 0, 64, 128, 191, 255, 255,
    ]);
    expect(atlas.data).not.toBe(layout.data);
    expect(atlas.glyphs).toBe(layout.glyphs);
    expect(atlas.fallback).toBe(layout.fallback);
    expect(atlas.glyphsById).toBe(layout.glyphsById);
    expect(atlas.distanceRange).toBe(2);
  });

  it("rejects invalid ranges, sizes and non-finite samples", () => {
    const valid = new Float32Array(layout.width * layout.height);
    for (const range of [0, -1, Infinity, NaN]) {
      expect(() => createSdfGlyphAtlas(layout, valid, range)).toThrow(/range/i);
    }
    expect(() => createSdfGlyphAtlas(layout, valid.subarray(1), 2)).toThrow(
      /texel/,
    );
    valid[0] = NaN;
    expect(() => createSdfGlyphAtlas(layout, valid, 2)).toThrow(/finite/);
  });
});
