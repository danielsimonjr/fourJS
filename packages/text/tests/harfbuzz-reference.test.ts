import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import type { ShapeQuery, ShapingEngine } from "../src/shaping-types.js";

// Recorded with harfbuzzjs 0.4.13 and the WASM pinned in harfbuzz.test.ts.
// Preserve the expected values when testing another ShapingEngine (#1797).
function checkReference(engine: ShapingEngine) {
  const add = (name: string) =>
    engine.addFont(
      readFileSync(
        new URL(
          `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
          import.meta.url,
        ),
      ),
    );
  const sans = add("NotoSans");
  const arabic = add("NotoSansArabic");
  const glyphs = (query: ShapeQuery) => {
    const runs = engine.shape(query);
    expect(runs).toHaveLength(1);
    return runs[0].glyphs.map((g) => [
      g.glyphId,
      g.cluster,
      g.advanceX,
      g.advanceY,
      g.offsetX,
      g.offsetY,
    ]);
  };
  const latin = { fontId: sans, script: "Latn" };
  expect(glyphs({ ...latin, text: "ffi" })).toEqual([[1654, 0, 946, 0, 0, 0]]);
  expect(glyphs({ ...latin, text: "ffi", features: { liga: 0 } })).toEqual([
    [73, 0, 344, 0, 0, 0],
    [73, 1, 344, 0, 0, 0],
    [76, 2, 258, 0, 0, 0],
  ]);
  expect(glyphs({ ...latin, text: "AV" })).toEqual([
    [36, 0, 599, 0, 0, 0],
    [57, 1, 600, 0, 0, 0],
  ]);
  expect(glyphs({ ...latin, text: "AV", features: { kern: 0 } })).toEqual([
    [36, 0, 639, 0, 0, 0],
    [57, 1, 600, 0, 0, 0],
  ]);
  expect(glyphs({ ...latin, text: "x\u0301" })).toEqual([
    [91, 0, 529, 0, 0, 0],
    [2663, 0, 0, 0, 6, 0],
  ]);
  // The missing character consumes two UTF-16 code units.
  expect(glyphs({ ...latin, text: "A😀V" })).toEqual([
    [36, 0, 639, 0, 0, 0],
    [0, 1, 600, 0, 0, 0],
    [57, 3, 600, 0, 0, 0],
  ]);
  expect(glyphs({ fontId: sans, script: "Grek", text: "α\u0301β" })).toEqual([
    [376, 0, 623, 0, 0, 0],
    [382, 2, 613, 0, 0, 0],
  ]);
  expect(glyphs({ fontId: sans, script: "Cyrl", text: "Жизнь" })).toEqual([
    [430, 0, 854, 0, 0, 0],
    [464, 1, 643, 0, 0, 0],
    [463, 2, 490, 0, 0, 0],
    [469, 3, 637, 0, 0, 0],
    [484, 4, 594, 0, 0, 0],
  ]);
  const rtl = { fontId: arabic, script: "Arab", direction: "rtl" } as const;
  expect(glyphs({ ...rtl, text: "سلام" })).toEqual([
    [1083, 0, 784, 0, 0, 0],
    [705, 1, 599, 0, 0, 0],
    [770, 3, 484, 0, 0, 0],
  ]);
  expect(glyphs({ ...rtl, text: "بِسْمِ" })).toEqual([
    [102, 0, 269, 0, 0, 0],
    [609, 0, 0, 0, -35, -191],
    [1085, 2, 850, 0, 0, 0],
    [1228, 2, 0, 0, 301, -126],
    [771, 4, 562, 0, 0, 0],
    [609, 4, 0, 0, 139, 0],
  ]);
}
it("matches the reference glyphs, UTF-16 clusters and positioning for four scripts", async () => {
  const engine = await HarfBuzzShapingEngine.create({
    wasm: readFileSync(
      new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
    ),
  });
  try {
    checkReference(engine);
  } finally {
    engine.dispose();
  }
});
