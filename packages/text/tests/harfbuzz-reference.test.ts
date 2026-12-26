import { shapeParagraphWithBidi } from "../src/bidi.js";
import { NativeShapingEngine } from "../src/native.js";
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
  // Compare the 2048-unit DejaVu subset in visual order after bidi resolution.
  const second = engine.addFont(
    readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/dejavu-shaping.ttf",
        import.meta.url,
      ),
    ),
  );
  const visual = (text: string, fontId = second, fontIds?: string[]) =>
    shapeParagraphWithBidi(engine, {
      fontId,
      text,
      ...(fontIds ? { fontIds } : {}),
    }).flatMap((run) =>
      run.glyphs.map((g) => [
        g.glyphId,
        g.cluster,
        g.advanceX,
        g.offsetX,
        g.offsetY,
      ]),
    );
  expect(visual("AV")).toEqual([
    [2, 0, 620, 0, 0],
    [3, 1, 684, 0, 0],
  ]);
  expect(visual("ffi")).toEqual([[29, 0, 967, 0, 0]]);
  expect(visual("αβ")).toEqual([
    [12, 0, 659, 0, 0],
    [13, 1, 638, 0, 0],
  ]);
  expect(visual("Жизнь")).toEqual([
    [14, 0, 1077, 0, 0],
    [16, 1, 650, 0, 0],
    [15, 2, 532, 0, 0],
    [17, 3, 654, 0, 0],
    [18, 4, 589, 0, 0],
  ]);
  expect(visual("بِسْمِ")).toEqual([
    [24, 4, 0, -133, -293],
    [44, 4, 666, 0, 0],
    [25, 2, 0, 67, -146],
    [40, 2, 892, 0, 0],
    [24, 0, 0, -104, -171],
    [36, 0, 278, 0, 0],
  ]);
  expect(visual("x́")).toEqual([
    [7, 0, 592, 0, 0],
    [11, 0, 0, -44, 0],
  ]);
  expect(visual("ب\u200dب")).toEqual([
    [35, 2, 982, 0, 0],
    [1, 0, 0, 0, 0],
    [36, 0, 278, 0, 0],
  ]);
  expect(visual("ب\u200cب")).toEqual([
    [20, 2, 941, 0, 0],
    [1, 1, 0, 0, 0],
    [20, 0, 941, 0, 0],
  ]);
  expect(visual("A سلام V")).toEqual([
    [2, 0, 684, 0, 0],
    [1, 1, 318, 0, 0],
    [23, 5, 619, 0, 0],
    [48, 3, 597, 0, 0],
    [39, 2, 838, 0, 0],
    [1, 6, 318, 0, 0],
    [3, 7, 684, 0, 0],
  ]);
  const fallback = shapeParagraphWithBidi(engine, {
    fontId: sans,
    fontIds: [sans, arabic],
    text: "A سلام V",
  }).flatMap((r) => r.glyphs);
  expect(fallback.map((g) => [g.glyphId, g.cluster, g.fontId])).toEqual([
    [36, 0, sans],
    [3, 1, sans],
    [770, 5, arabic],
    [705, 3, arabic],
    [1083, 2, arabic],
    [3, 6, sans],
    [57, 7, sans],
  ]);
  // The shadda must attach to the base before the vowel, regardless
  // of the order in the input. This affects both glyph order and anchors.
  for (const text of ["تَحِيَّة", "تَحِيَّة"]) {
    expect(
      glyphs({ fontId: arabic, script: "Arab", direction: "rtl", text }),
    ).toEqual([
      [1278, 0, 299, 0, 0, 0],
      [292, 0, 0, 0, -20, 148],
      [420, 2, 637, 0, 0, 0],
      [609, 2, 0, 0, 119, 0],
      [1505, 4, 373, 0, 0, 0],
      [1163, 4, 0, 0, 25, -175],
      [292, 4, 0, 0, 17, 25],
      [1282, 7, 486, 0, 0, 0],
    ]);
  }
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

it("matches the same four-script reference in TypeScript", () => {
  const engine = new NativeShapingEngine();
  try {
    checkReference(engine);
  } finally {
    engine.dispose();
  }
});
