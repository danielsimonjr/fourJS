import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Path } from "@fourjs/geometry";
import { buildGlyphAtlas, layoutText, layoutTextOnPath } from "../src/index.js";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";

function square() {
  return new Path().moveTo(0, 0).lineTo(1, 0).lineTo(1, 1).lineTo(0, 1).close();
}
const atlas = buildGlyphAtlas();
const size = 0.5;
it("accumulates exact glyph advances on the unit square's first edge", () => {
  const glyphs = layoutTextOnPath("ABC", atlas, square(), { size });
  const step = atlas.glyphs.get("A")!.advance * (size / atlas.lineHeight);
  expect(glyphs.map((g) => g.origin)).toEqual([
    { x: 0, y: 0 },
    { x: step, y: 0 },
    { x: step + step, y: 0 },
  ]);
  expect(glyphs.map((g) => g.distance)).toEqual([0, step, step + step]);
  expect(glyphs.map((g) => g.quad)).toEqual(
    layoutText("ABC", atlas, { size }).quads,
  );
});
it("keeps blank advances and rotates the full UV cell at the corner", () => {
  const path = square();
  const glyphs = layoutTextOnPath("A B", atlas, path, { size: 1 });
  const turn = glyphs[1];
  expect(turn.origin).toEqual({ x: 1, y: 0 });
  expect(turn.tangent).toEqual({ x: 0, y: 1 });
  const { y0, y1 } = turn.quad;
  expect(turn.corners).toEqual([
    { x: 1 - y0, y: 0 },
    { x: 1 - y0, y: 0.5 },
    { x: 1 - y1, y: 0.5 },
    { x: 1 - y1, y: 0 },
  ]);
  path.lineTo(5, 5);
  expect(Object.isFrozen(glyphs)).toBe(true);
  expect(Object.isFrozen(turn.corners[0])).toBe(true);
});
it("samples the pen independently of overhang, spacing, shifts and mixed sizes", () => {
  const styled = layoutTextOnPath(
    "AB",
    { ...atlas, leftBearing: 3 },
    square(),
    {
      size,
      letterSpacing: 0.25,
      spans: [{ start: 1, end: 2, size: 1, baselineShift: 0.25 }],
    },
  );
  expect(styled.map((g) => g.distance)).toEqual([0, 0.5]);
  expect(styled[0].corners[0].x).toBe(-0.125);
  expect(styled[1].corners[0]).toEqual({
    x: 0.25,
    y: 0.25 - atlas.descent / atlas.lineHeight,
  });
});
it("keeps an endpoint despite floating-point cancellation in shifted glyph heights", () => {
  const glyphs = layoutTextOnPath(
    "A\nB",
    { ...atlas, leftBearing: 3 },
    square(),
    { size: 0.1, spans: [{ start: 0, end: 1, baselineShift: 100 }] },
  );
  expect(glyphs.map((g) => g.distance)).toEqual([0, 0]);
  expect(glyphs[1].corners[0].y).toBe(
    -0.1 - atlas.descent * (0.1 / atlas.lineHeight),
  );
});
it("clips origins outside an open baseline, keeping both endpoints", () => {
  const line = new Path().moveTo(0, 0).lineTo(0, 1);
  const glyphs = layoutTextOnPath("ABCDE", atlas, line, {
    size: 1,
    startOffset: -0.5,
  });
  expect(glyphs.map((g) => g.distance)).toEqual([0, 0.5, 1]);
  expect(glyphs[2].origin).toEqual({ x: 0, y: 1 });
  expect(layoutTextOnPath("", atlas, line, { size })).toEqual([]);
  expect(() =>
    layoutTextOnPath("A", atlas, line, { size, startOffset: NaN }),
  ).toThrow(RangeError);
  expect(() => layoutTextOnPath("A", atlas, new Path(), { size })).toThrow(
    RangeError,
  );
});
it("retains automatic Arabic/Latin visual order on a curved baseline", async () => {
  const wasm = readFileSync(
    new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
  );
  const shaper = await HarfBuzzShapingEngine.create({ wasm });
  try {
    const fontIds = ["NotoSansArabic", "NotoSans"].map((name) =>
      shaper.addFont(
        readFileSync(
          new URL(
            `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
            import.meta.url,
          ),
        ),
      ),
    );
    const options = {
      size,
      shaper,
      fontId: fontIds[0],
      fontIds,
      tolerance: 0.001,
    };
    const text = "با Hi";
    const path = new Path().moveTo(0, 0).quadraticCurveTo(2, 0, 2, 2);
    const flat = layoutText(text, atlas, options);
    const placed = layoutTextOnPath(text, atlas, path, options);
    expect(placed.map((g) => g.quad)).toEqual(flat.quads);
    expect(placed[0].quad.cluster).toBe(1);
    expect(placed.at(-1)!.quad.cluster).toBe(4);
    expect(placed.at(-1)!.tangent.y).toBeGreaterThan(placed[0].tangent.y);
    expect(placed.at(-1)!.origin.y).toBeGreaterThan(0);
  } finally {
    shaper.dispose();
  }
});
