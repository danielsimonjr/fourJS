import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  contourSegments,
  createOutlineOracle,
  decodeFontBytes,
  flattenCommands,
  GLYPH_CHARACTER,
  meanDistance,
  medianDistance,
  medianOfThree,
  MSDF_RANGE,
  PIXELS_PER_EM,
  trueDistance,
} from "../../../tests/browser/fixtures/opentype-sdf-expected.mjs";
import {
  createOpenTypeMsdfAtlas,
  openTypeGlyphOutline,
} from "../src/opentype.js";

/** Same gates as the browser fixture's CPU texel pass — run once in Node. */
const ENCODE_STEP = (2 * MSDF_RANGE) / 255;
const FLATTENING_BOUND_TEXELS = 0.002;
const SPREAD_FLOOR_TEXELS = 1;

const bytes = decodeFontBytes();

describe("OpenType MSDF fixture CPU oracle", () => {
  it("matches trueDistance on the glyph cell grid", () => {
    const outline = openTypeGlyphOutline(bytes, GLYPH_CHARACTER);
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: GLYPH_CHARACTER,
      pixelsPerEm: PIXELS_PER_EM,
      distanceRange: MSDF_RANGE,
    });
    const cell = atlas.glyphs.get(GLYPH_CHARACTER);
    const contours = flattenCommands(
      outline.commands,
      PIXELS_PER_EM / outline.unitsPerEm,
      atlas.descent,
    );
    const segments = contourSegments(contours);
    const oracle = createOutlineOracle(segments, cell.width, cell.height);
    for (let y = 0; y < cell.height; y++) {
      for (let x = 0; x < cell.width; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        expect(oracle.signedDistance(px, py)).toBe(
          trueDistance(px, py, segments),
        );
      }
    }
  });

  it("keeps the atlas median field and channel spread on every cell texel", () => {
    const atlas = createOpenTypeMsdfAtlas(bytes, {
      characters: GLYPH_CHARACTER,
      pixelsPerEm: PIXELS_PER_EM,
      distanceRange: MSDF_RANGE,
    });
    const cell = atlas.glyphs.get(GLYPH_CHARACTER);
    const outline = openTypeGlyphOutline(bytes, GLYPH_CHARACTER);
    const contours = flattenCommands(
      outline.commands,
      PIXELS_PER_EM / outline.unitsPerEm,
      atlas.descent,
    );
    const segments = contourSegments(contours);
    const oracle = createOutlineOracle(segments, cell.width, cell.height);
    const clampRange = (value) =>
      Math.max(-MSDF_RANGE, Math.min(MSDF_RANGE, value));

    expect(medianOfThree(0.2, 0.8, 0.5)).toBe(0.5);
    expect(medianOfThree(0.1, 0.2, 0.9)).toBe(0.2);
    expect((0.1 + 0.2 + 0.9) / 3).not.toBe(0.2);

    expect(atlas.ascent + atlas.descent).toBe(atlas.cellHeight);
    expect(atlas.lineHeight).toBe(atlas.cellHeight);
    for (const side of [atlas.width, atlas.height]) {
      expect(side & (side - 1)).toBe(0);
    }

    let worst = 0;
    let maxSpread = 0;
    let saturatedInside = 0;
    let saturatedOutside = 0;
    for (let y = 0; y < cell.height; y++) {
      for (let x = 0; x < cell.width; x++) {
        const texel = ((cell.y + y) * atlas.width + cell.x + x) * 4;
        const channels = [0, 1, 2].map((c) => atlas.data[texel + c] / 255);
        const decoded = medianDistance(channels, MSDF_RANGE);
        const exact = oracle.signedDistance(x + 0.5, y + 0.5);
        worst = Math.max(worst, Math.abs(decoded - clampRange(exact)));
        maxSpread = Math.max(
          maxSpread,
          Math.abs(meanDistance(channels, MSDF_RANGE) - decoded),
        );
        if (exact >= MSDF_RANGE) saturatedInside += 1;
        if (exact <= -MSDF_RANGE) saturatedOutside += 1;
      }
    }
    expect(worst).toBeLessThanOrEqual(ENCODE_STEP + FLATTENING_BOUND_TEXELS);
    expect(maxSpread).toBeGreaterThanOrEqual(SPREAD_FLOOR_TEXELS);
    expect(saturatedInside).toBeGreaterThan(0);
    expect(saturatedOutside).toBeGreaterThan(0);

    // Sanity: fixture font bytes match the repo file the page embeds.
    const disk = readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/noto-geometry.ttf",
        import.meta.url,
      ),
    );
    expect(Buffer.from(bytes).equals(disk)).toBe(true);
  });
});
