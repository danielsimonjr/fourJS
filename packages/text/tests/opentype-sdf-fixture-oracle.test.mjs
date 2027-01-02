import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  contourSegments,
  createOutlineOracle,
  decodeFontBytes,
  flattenCommands,
  GLYPH_CHARACTER,
  MSDF_RANGE,
  PIXELS_PER_EM,
  trueDistance,
} from "../../../tests/browser/fixtures/opentype-sdf-expected.mjs";
import { buildFixtureAtlas } from "./opentype-sdf-fixture-atlas.mjs";
import { openTypeGlyphOutline } from "../src/opentype.js";

const bytes = decodeFontBytes();

describe("OpenType MSDF fixture CPU oracle", () => {
  it("matches trueDistance on the glyph cell grid", () => {
    const outline = openTypeGlyphOutline(bytes, GLYPH_CHARACTER);
    const atlas = buildFixtureAtlas(bytes, {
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
      const py = y + 0.5;
      const gap = (s) =>
        Math.max(0, Math.min(s.ay, s.by) - py, py - Math.max(s.ay, s.by));
      const row = [...segments].sort((a, b) => gap(a) - gap(b));
      let distance = Infinity;
      for (let x = 0; x < cell.width; x++) {
        const px = x + 0.5;
        // Moving one pixel can increase the nearest distance by at most one.
        // Round up, retaining every segment crossing this row for winding.
        const limit = Math.ceil(Math.abs(distance)) + 1;
        let count = 0;
        while (count < row.length && gap(row[count]) <= limit) count++;
        distance = trueDistance(px, py, row.slice(0, count));
        expect(oracle.signedDistance(px, py)).toBe(distance);
      }
    }
  }, 20_000);

  it("uses the same embedded font bytes as the browser page", () => {
    const disk = readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/noto-geometry.ttf",
        import.meta.url,
      ),
    );
    expect(Buffer.from(bytes).equals(disk)).toBe(true);
  });
});
