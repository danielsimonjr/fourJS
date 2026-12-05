import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import { buildGlyphAtlas, layoutText } from "../src/index.js";
import type { GlyphAtlasEntry } from "../src/glyph-atlas.js";
import { shapeParagraphWithBidi } from "../src/bidi.js";
import {
  isCombiningMarkCodePoint,
  resolveShapeFontIds,
  validateShapingDirection,
} from "../src/shaping.js";

const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);

const fontBytes = (name: string) =>
  readFileSync(
    new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
  );

const ink = (advance = 1000): GlyphAtlasEntry => ({
  char: "",
  u0: 0,
  v0: 0,
  u1: 1,
  v1: 1,
  advance,
  blank: false,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
});

function atlasWithFontGlyphs(
  byFont: ReadonlyMap<string, ReadonlyMap<number, GlyphAtlasEntry>>,
) {
  const base = buildGlyphAtlas();
  return {
    ...base,
    glyphsById: new Map(),
    glyphsByFontId: byFont,
  };
}

async function engineWithFonts(
  names: readonly string[],
): Promise<{ engine: HarfBuzzShapingEngine; fontIds: string[] }> {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  const fontIds = names.map((name) => engine.addFont(fontBytes(name)));
  return { engine, fontIds };
}

function glyphIds(
  engine: HarfBuzzShapingEngine,
  query: Parameters<HarfBuzzShapingEngine["shape"]>[0],
): number[] {
  return engine.shape(query).flatMap((run) => run.glyphs.map((g) => g.glyphId));
}

function x0Positions(
  text: string,
  atlas: ReturnType<typeof atlasWithFontGlyphs>,
  options: Parameters<typeof layoutText>[2],
): number[] {
  return layoutText(text, atlas, options).quads.map((q) => q.x0);
}

describe("ordered multi-font fallback (#1411b)", () => {
  it("uses the secondary font only for code points the primary lacks", async () => {
    const { engine, fontIds } = await engineWithFonts([
      "NotoSans-Regular.ttf",
      "NotoSansArabic-Regular.ttf",
    ]);
    try {
      const [latinId, arabicId] = fontIds;
      const text = "A\u0628";
      const query = {
        text,
        fontId: latinId,
        fontIds,
        features: { liga: 1 as const },
      };
      expect(glyphIds(engine, query)).toEqual([36, 100]);
      const byFont = new Map([
        [latinId, new Map([[36, ink()]])],
        [arabicId, new Map([[100, ink()]])],
      ]);
      const atlas = atlasWithFontGlyphs(byFont);
      const xs = x0Positions(text, atlas, {
        size: 1,
        shaper: engine,
        fontId: latinId,
        fontIds,
        features: { liga: 1 as const },
      });
      expect(xs).toHaveLength(2);
      expect(xs[1]).toBeGreaterThan(xs[0]);
    } finally {
      engine.dispose();
    }
  });

  it("keeps the primary glyph id when both fonts cover a code point", async () => {
    const { engine, fontIds } = await engineWithFonts([
      "NotoSans-Regular.ttf",
      "NotoSansArabic-Regular.ttf",
    ]);
    try {
      const [latinId] = fontIds;
      const text = " ";
      const query = {
        text,
        fontId: latinId,
        fontIds,
        features: { liga: 1 as const },
      };
      const ids = glyphIds(engine, query);
      expect(ids).toEqual([3]);
      const solo = engine.shape({
        text,
        fontId: latinId,
        features: { liga: 1 as const },
      });
      expect(ids[0]).toBe(solo[0]?.glyphs[0]?.glyphId);
    } finally {
      engine.dispose();
    }
  });

  it("shapes missing code points as notdef on the primary font", async () => {
    const { engine, fontIds } = await engineWithFonts([
      "NotoSans-Regular.ttf",
      "NotoSansArabic-Regular.ttf",
    ]);
    try {
      const [latinId] = fontIds;
      const text = "\u2620";
      expect(glyphIds(engine, { text, fontId: latinId, fontIds })).toEqual([0]);
      const atlas = atlasWithFontGlyphs(new Map());
      const layout = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId: latinId,
        fontIds,
      });
      expect(layout.quads).toHaveLength(1);
      expect(layout.quads[0]?.u0).toBe(atlas.fallback.u0);
    } finally {
      engine.dispose();
    }
  });

  it("applies fallback inside a mixed-direction paragraph", async () => {
    const { engine, fontIds } = await engineWithFonts([
      "NotoSans-Regular.ttf",
      "NotoSansArabic-Regular.ttf",
    ]);
    try {
      const [latinId, arabicId] = fontIds;
      const text = "\u0628\u0627 \u2620 Hi";
      const byFont = new Map([
        [
          latinId,
          new Map([
            [0, ink()],
            [40, ink()],
            [43, ink()],
          ]),
        ],
        [
          arabicId,
          new Map([
            [100, ink()],
            [99, ink()],
          ]),
        ],
      ]);
      const atlas = atlasWithFontGlyphs(byFont);
      const layout = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId: latinId,
        fontIds,
        paragraphBidi: shapeParagraphWithBidi,
        features: { liga: 1 as const },
      });
      const skull = layout.quads.find((q) => q.u0 === atlas.fallback.u0);
      expect(skull).toBeDefined();
      expect(layout.quads.length).toBeGreaterThan(3);
      const runs = shapeParagraphWithBidi(engine, {
        text,
        fontId: latinId,
        fontIds,
        features: { liga: 1 as const },
      });
      const shapedIds = runs.flatMap((r) => r.glyphs.map((g) => g.glyphId));
      const zeroCount = shapedIds.filter((id) => id === 0).length;
      expect(zeroCount).toBe(1);
    } finally {
      engine.dispose();
    }
  });

  it("matches single-font shaping byte-for-byte when only one font is listed", async () => {
    const { engine, fontIds } = await engineWithFonts(["NotoSans-Regular.ttf"]);
    try {
      const fontId = fontIds[0];
      if (!fontId) throw new Error("expected font id");
      const text = "Hello fi";
      const base = {
        text,
        fontId,
        features: { liga: 1 as const, kern: 1 as const },
      };
      const single = engine.shape(base);
      const listed = engine.shape({ ...base, fontIds: [fontId] });
      expect(JSON.stringify(listed)).toBe(JSON.stringify(single));
      expect(
        listed.flatMap((r) => r.glyphs).every((g) => g.fontId === undefined),
      ).toBe(true);
    } finally {
      engine.dispose();
    }
  });

  it("exercises shaping.ts public re-exports for coverage", () => {
    expect(resolveShapeFontIds({ text: "a", fontId: "primary" })).toEqual([
      "primary",
    ]);
    expect(() => validateShapingDirection("ttb")).toThrow(
      expect.objectContaining({ code: "NOT_IMPLEMENTED" }),
    );
    expect(isCombiningMarkCodePoint(0x0301)).toBe(true);
    expect(isCombiningMarkCodePoint(0x093e)).toBe(false);
  });
});
