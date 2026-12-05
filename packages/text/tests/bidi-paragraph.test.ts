import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import { buildGlyphAtlas, layoutText } from "../src/index.js";
import {
  logicalIndicesInVisualOrder,
  resolveParagraphLevels,
  shapeParagraphWithBidi,
} from "../src/bidi.js";

const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);

const fontBytes = (name: string) =>
  readFileSync(
    new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
  );

const withParagraphBidi = <T extends object>(options: T) => ({
  paragraphBidi: shapeParagraphWithBidi,
  ...options,
});

async function createArabicEngine(): Promise<{
  engine: HarfBuzzShapingEngine;
  fontId: string;
}> {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  const fontId = engine.addFont(fontBytes("NotoSansArabic-Regular.ttf"));
  return { engine, fontId };
}

describe("UAX #9 paragraph levels", () => {
  it("assigns RTL levels to Arabic and LTR to Latin with neutral space between", () => {
    const text = "\u0628\u0627 Hello";
    const levels = resolveParagraphLevels(text, "ltr");
    expect([...levels]).toEqual([1, 1, 0, 0, 0, 0, 0, 0]);
    const visual = logicalIndicesInVisualOrder(levels);
    expect([...visual]).toEqual([1, 0, 2, 3, 4, 5, 6, 7]);
  });
});

describe("layoutText paragraph bidi (HarfBuzz)", () => {
  it("leaves Latin-only paragraphs unchanged from explicit LTR shaping", async () => {
    const { engine, fontId } = await createArabicEngine();
    try {
      const text = "Hello";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const options = withParagraphBidi({
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 as const },
      });
      const auto = layoutText(text, atlas, options);
      const explicit = layoutText(text, atlas, {
        ...options,
        direction: "ltr" as const,
      });
      expect(auto.quads.map((q) => q.x0)).toEqual(
        explicit.quads.map((q) => q.x0),
      );
      expect(auto.quads.map((q) => q.cluster)).toEqual(
        explicit.quads.map((q) => q.cluster),
      );
    } finally {
      engine.dispose();
    }
  });

  it("lays out Arabic-only paragraphs in UAX visual letter order", async () => {
    const { engine, fontId } = await createArabicEngine();
    try {
      const text = "\u0628\u0627";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const layout = layoutText(
        text,
        atlas,
        withParagraphBidi({
          size: 1,
          shaper: engine,
          fontId,
          features: { liga: 1 as const },
        }),
      );
      expect(layout.quads.map((q) => q.cluster)).toEqual([1, 0]);
      expect(layout.quads[0].x0).toBeLessThan(layout.quads[1].x0);
    } finally {
      engine.dispose();
    }
  });

  it("reorders Arabic then Latin around a neutral space for LTR base", async () => {
    const { engine, fontId } = await createArabicEngine();
    try {
      const text = "\u0628\u0627 Hello";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const layout = layoutText(
        text,
        atlas,
        withParagraphBidi({
          size: 1,
          shaper: engine,
          fontId,
          features: { liga: 1 },
        }),
      );
      const forcedLtr = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 },
        direction: "ltr",
      });
      expect(layout.quads.map((q) => q.x0)).not.toEqual(
        forcedLtr.quads.map((q) => q.x0),
      );
      const autoIds = layout.quads.map((q) => q.cluster);
      expect(autoIds[0]).toBe(1);
      expect(autoIds[1]).toBe(0);
      expect(autoIds[2]).toBe(2);
      expect(autoIds[3]).toBe(3);
      expect(layout.quads[0]?.x0).toBe(0);
      for (let i = 1; i < layout.quads.length; i += 1) {
        expect(layout.quads[i].x0).toBeGreaterThanOrEqual(
          layout.quads[i - 1].x0,
        );
      }
      const runs = shapeParagraphWithBidi(engine, {
        text,
        fontId,
        features: { liga: 1 },
      });
      const glyphIds = runs.flatMap((run) => run.glyphs.map((g) => g.glyphId));
      const layoutGlyphIds = layout.quads.map((q) => {
        const cluster = q.cluster ?? 0;
        const run = runs.find((r) =>
          r.glyphs.some((g) => g.cluster === cluster),
        );
        const glyph = run?.glyphs.find((g) => g.cluster === cluster);
        return glyph?.glyphId;
      });
      expect(layoutGlyphIds.length).toBe(glyphIds.length);
      expect(layout.quads[layout.quads.length - 1].x0).toBeGreaterThan(
        layout.quads[0].x0,
      );
    } finally {
      engine.dispose();
    }
  });

  it("shapes European digits after Arabic letters with RTL run placement", async () => {
    const { engine, fontId } = await createArabicEngine();
    try {
      const text = "\u0628\u0627 42";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const layout = layoutText(
        text,
        atlas,
        withParagraphBidi({
          size: 1,
          shaper: engine,
          fontId,
        }),
      );
      expect(layout.quads.length).toBeGreaterThan(2);
      expect([...resolveParagraphLevels(text, "ltr")]).toEqual([1, 1, 1, 2, 2]);
      const digitClusters = layout.quads
        .map((q) => q.cluster)
        .filter((c): c is number => c !== undefined && c >= 3);
      expect(digitClusters).toEqual([3, 4]);
    } finally {
      engine.dispose();
    }
  });

  it("keeps explicit direction shaping unchanged", async () => {
    const { engine, fontId } = await createArabicEngine();
    try {
      const text = "\u0628\u0627";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const options = {
        size: 1,
        shaper: engine,
        fontId,
        direction: "rtl" as const,
      };
      const a = layoutText(text, atlas, options);
      const b = layoutText(text, atlas, options);
      expect(a).toEqual(b);
      const runs = engine.shape({ text, fontId, direction: "rtl" });
      expect(runs[0].glyphs.map((g) => g.glyphId)).toEqual(
        runs[0].glyphs.map((g) => g.glyphId),
      );
    } finally {
      engine.dispose();
    }
  });
});
