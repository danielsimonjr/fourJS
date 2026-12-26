/**
 * Challenger tests for PR #1531 layout: HarfBuzz run shaping, bearing, wrap,
 * alignment, explicit direction, Latin-only identity, and automatic bidi.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import {
  IdentityShapingEngine,
  buildGlyphAtlas,
  layoutText,
  type GlyphAtlas,
} from "../src/index.js";
import { bidiClassOf, shapeParagraphWithBidi } from "../src/bidi.js";
import { bidiClassOf as lookup } from "../src/bidi-class-lookup.js";
import { registerDefaultParagraphBidi } from "../src/text-layout.js";
import type { ShapeQuery, ShapedRun, ShapingEngine } from "../src/shaping.js";

const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);

const fontBytes = (name: string) =>
  readFileSync(
    new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
  );

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function withBearing(atlas: GlyphAtlas, leftBearing: number): GlyphAtlas {
  return { ...atlas, leftBearing };
}

describe("issue/plan automatic mixed-direction paragraphs", () => {
  it("layoutText with a shaper and omitted direction reorders Arabic+Latin without an opt-in hook", async () => {
    // Issue #1411 remaining requirement: "automatic mixed-direction paragraphs".
    // Plan #1411a: Arabic then Latin with a neutral space, UAX #9 LTR base,
    // asserted from layoutText — not from a caller-supplied hook.
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSansArabic-Regular.ttf"));
      const text = "\u0628\u0627 Hello";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const automatic = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 },
      });
      const hooked = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 },
        paragraphBidi: shapeParagraphWithBidi,
      });
      expect(
        automatic.quads.map((q) => q.cluster),
        "omitting direction must run UAX #9 without paragraphBidi",
      ).toEqual(hooked.quads.map((q) => q.cluster));
      expect(automatic.quads.map((q) => q.cluster).slice(0, 3)).toEqual([
        1, 0, 2,
      ]);
    } finally {
      engine.dispose();
    }
  });
});

describe("no-hook shaped layout is byte-identical to main (direction undefined)", () => {
  let previousHook: ReturnType<typeof registerDefaultParagraphBidi>;

  beforeEach(() => {
    previousHook = registerDefaultParagraphBidi(undefined);
  });

  afterEach(() => {
    registerDefaultParagraphBidi(previousHook);
  });

  class RecordingEngine implements ShapingEngine {
    readonly name = "record";
    readonly version = "0";
    readonly queries: ShapeQuery[] = [];
    readonly inner = new IdentityShapingEngine();
    addFont(bytes: Uint8Array): string {
      return this.inner.addFont(bytes);
    }
    removeFont(id: string): void {
      this.inner.removeFont(id);
    }
    shape(query: ShapeQuery): readonly ShapedRun[] {
      this.queries.push(query);
      return this.inner.shape(query);
    }
    dispose(): void {
      this.inner.dispose();
    }
  }

  it("passes the ShapeQuery unchanged when no hook is registered", () => {
    const engine = new RecordingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    layoutText("Hello", atlas, { size: 1, shaper: engine, fontId });
    expect(engine.queries).toHaveLength(1);
    expect(engine.queries[0]?.direction).toBeUndefined();
    engine.dispose();
  });

  it("runs UAX #9 after the default hook is registered", () => {
    const engine = new RecordingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    const text = "\u0628\u0627 Hello";
    const withoutHook = layoutText(text, atlas, {
      size: 1,
      shaper: engine,
      fontId,
    });
    expect(withoutHook.quads.map((q) => q.cluster).slice(0, 2)).toEqual([0, 1]);
    registerDefaultParagraphBidi(shapeParagraphWithBidi);
    engine.queries.length = 0;
    const automatic = layoutText(text, atlas, {
      size: 1,
      shaper: engine,
      fontId,
    });
    const hooked = layoutText(text, atlas, {
      size: 1,
      shaper: engine,
      fontId,
      paragraphBidi: shapeParagraphWithBidi,
    });
    expect(automatic.quads.map((q) => q.cluster).slice(0, 2)).toEqual([1, 0]);
    expect(automatic.quads.map((q) => q.cluster)).toEqual(
      hooked.quads.map((q) => q.cluster),
    );
    expect(engine.queries.some((q) => q.direction === "rtl")).toBe(true);
    engine.dispose();
  });

  it("keeps IdentityShapingEngine layout identical to explicit LTR without a hook", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    const omitted = layoutText("Hello", atlas, {
      size: atlas.lineHeight,
      shaper: engine,
      fontId,
    });
    const explicit = layoutText("Hello", atlas, {
      size: atlas.lineHeight,
      shaper: engine,
      fontId,
      direction: "ltr",
    });
    expect(JSON.stringify(omitted)).toBe(JSON.stringify(explicit));
    engine.dispose();
  });
});

describe("HarfBuzz visual-order layout", () => {
  it("glyph ids match per-run HarfBuzz shaping and x advances are monotonic", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSansArabic-Regular.ttf"));
      const text = "\u0628\u0627 Hello";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const layout = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        paragraphBidi: shapeParagraphWithBidi,
      });
      const runs = shapeParagraphWithBidi(engine, { text, fontId });
      const expectedIds = runs.flatMap((r) => r.glyphs.map((g) => g.glyphId));
      const arabic = engine.shape({
        text: "\u0628\u0627",
        fontId,
        direction: "rtl",
      });
      const latin = engine.shape({
        text: " Hello",
        fontId,
        direction: "ltr",
      });
      const arabicVisual = arabic[0].glyphs.slice().reverse();
      expect(expectedIds.slice(0, arabicVisual.length)).toEqual(
        arabicVisual.map((g) => g.glyphId),
      );
      expect(expectedIds.slice(arabicVisual.length)).toEqual(
        latin[0].glyphs.map((g) => g.glyphId),
      );
      for (let i = 1; i < layout.quads.length; i += 1) {
        expect(layout.quads[i].x0).toBeGreaterThanOrEqual(
          layout.quads[i - 1].x0,
        );
      }
      expect(layout.quads.map((q) => q.cluster).slice(0, 2)).toEqual([1, 0]);
    } finally {
      engine.dispose();
    }
  });

  it("applies leftBearing exactly once on the bidi path", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSans-Regular.ttf"));
      const atlas = withBearing(
        { ...buildGlyphAtlas(), glyphsById: new Map() },
        4,
      );
      const text = "Hi \u05d0";
      const size = 12;
      const scale = size / atlas.lineHeight;
      const layout = layoutText(text, atlas, {
        size,
        shaper: engine,
        fontId,
        paragraphBidi: shapeParagraphWithBidi,
      });
      const noBearing = layoutText(text, withBearing(atlas, 0), {
        size,
        shaper: engine,
        fontId,
        paragraphBidi: shapeParagraphWithBidi,
      });
      expect(layout.quads.length).toBe(noBearing.quads.length);
      for (let i = 0; i < layout.quads.length; i += 1) {
        expect(layout.quads[i].x0).toBeCloseTo(
          noBearing.quads[i].x0 - 4 * scale,
          8,
        );
        expect(layout.quads[i].x1 - layout.quads[i].x0).toBeCloseTo(
          noBearing.quads[i].x1 - noBearing.quads[i].x0,
          8,
        );
      }
    } finally {
      engine.dispose();
    }
  });

  it("keeps explicit direction (#1372) identical with or without the hook", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSansArabic-Regular.ttf"));
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const text = "\u0628\u0627";
      const a = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        direction: "rtl",
      });
      const b = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        direction: "rtl",
        paragraphBidi: shapeParagraphWithBidi,
      });
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    } finally {
      engine.dispose();
    }
  });

  it("makes Latin-only bidi output byte-identical to explicit LTR (main path)", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSans-Regular.ttf"));
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const text = "Hello";
      const auto = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        paragraphBidi: shapeParagraphWithBidi,
      });
      const main = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
        direction: "ltr",
      });
      expect(JSON.stringify(auto.quads)).toBe(JSON.stringify(main.quads));
      const registered = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId,
      });
      expect(JSON.stringify(registered.quads)).toBe(JSON.stringify(main.quads));
    } finally {
      engine.dispose();
    }
  });
});

describe("wrapWidth and alignment with mixed runs", () => {
  it("wraps in logical order before L2 (AN island must not steal a later cluster)", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    const text = "A \u0661\u0662 B";
    const size = atlas.lineHeight;
    const scale = size / atlas.lineHeight;
    const advance = atlas.fallback.advance * scale;
    const layout = layoutText(text, atlas, {
      size,
      shaper: engine,
      fontId,
      paragraphBidi: shapeParagraphWithBidi,
      wrapWidth: advance * 3,
    });
    expect(layout.lineCount).toBeGreaterThan(1);
    const line0 = layout.quads.filter((q) => q.y0 === layout.quads[0]?.y0);
    const clusters = line0.map((q) => q.cluster ?? -1);
    const sorted = [...clusters].sort((a, b) => a - b);
    const contiguous = sorted.every((c, i) => c === sorted[0] + i);
    expect(
      contiguous,
      `line 0 clusters ${clusters.join(",")} are not a logical prefix (wrap after L2?)`,
    ).toBe(true);
    engine.dispose();
  });

  it("shifts mixed runs for center and right alignment", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    const text = "Hi \u05d0\u05d1\nHello there extra";
    const left = layoutText(text, atlas, {
      size: atlas.lineHeight,
      shaper: engine,
      fontId,
      paragraphBidi: shapeParagraphWithBidi,
      align: "left",
    });
    const right = layoutText(text, atlas, {
      size: atlas.lineHeight,
      shaper: engine,
      fontId,
      paragraphBidi: shapeParagraphWithBidi,
      align: "right",
    });
    const center = layoutText(text, atlas, {
      size: atlas.lineHeight,
      shaper: engine,
      fontId,
      paragraphBidi: shapeParagraphWithBidi,
      align: "center",
    });
    expect(right.quads[0].x0).toBeGreaterThan(left.quads[0].x0);
    expect(center.quads[0].x0).toBeGreaterThan(left.quads[0].x0);
    expect(center.quads[0].x0).toBeLessThan(right.quads[0].x0);
    engine.dispose();
  });
});

describe("packet constraints (index, ui-demo, size-limit, typing)", () => {
  it("marks shaping entries as side-effect modules so registration survives tree-shaking", () => {
    const pkg = JSON.parse(
      readFileSync(join(ROOT, "packages/text/package.json"), "utf8"),
    ) as { sideEffects: string[] };
    expect(pkg.sideEffects).toEqual([
      "./dist/harfbuzz/index.js",
      "./src/harfbuzz/index.ts",
      "./dist/native.js",
      "./src/native.ts",
    ]);
    const notice = readFileSync(
      join(ROOT, "packages/text/src/bidi/NOTICE.md"),
      "utf8",
    );
    expect(notice).toMatch(/bidi-js 1\.1\.0/);
    expect(notice).toMatch(/MIT/);
  });

  it("does not re-export bidi from packages/text/src/index.ts", () => {
    const index = readFileSync(
      join(ROOT, "packages/text/src/index.ts"),
      "utf8",
    );
    expect(index).not.toMatch(/bidi/);
  });

  it("leaves sdf-atlas.ts and msdf-atlas.ts untouched by this packet's public surface", () => {
    const sdf = readFileSync(
      join(ROOT, "packages/text/src/sdf-atlas.ts"),
      "utf8",
    );
    const msdf = readFileSync(
      join(ROOT, "packages/text/src/msdf-atlas.ts"),
      "utf8",
    );
    expect(sdf).not.toMatch(/paragraphBidi|bidiClassOf|shapeParagraphWithBidi/);
    expect(msdf).not.toMatch(
      /paragraphBidi|bidiClassOf|shapeParagraphWithBidi/,
    );
  });

  it("keeps ui-demo off the bidi module graph", () => {
    const main = readFileSync(join(ROOT, "examples/ui-demo/main.ts"), "utf8");
    expect(main).not.toMatch(/bidi|paragraphBidi|shapeParagraphWithBidi/);
  });

  it("does not change .size-limit.json thresholds", () => {
    const limits = JSON.parse(
      readFileSync(join(ROOT, ".size-limit.json"), "utf8"),
    );
    expect(limits).toEqual([
      {
        path: "examples/first-2d-scene/dist/assets/*.js",
        limit: "150 kB",
        gzip: true,
      },
      {
        path: "examples/first-3d-scene/dist/assets/*.js",
        limit: "61.2 kB",
        gzip: true,
      },
      {
        path: "examples/particles-demo/dist/assets/*.js",
        limit: "61.1 kB",
        gzip: true,
      },
      {
        path: "examples/ui-demo/dist/assets/*.js",
        limit: "69.9 kB",
        gzip: true,
      },
      {
        path: "examples/flagship/one-scene-everything-moves/dist/assets/*.js",
        limit: "3.20 MB",
        gzip: true,
      },
      {
        path: "examples/flagship/motor-digital-twin/dist/assets/*.js",
        limit: "1.88 MB",
        gzip: true,
      },
      {
        path: "examples/character-controller/dist/assets/*.js",
        limit: "1.80 MB",
        gzip: true,
      },
      {
        path: "examples/canvas-backend/dist/assets/*.js",
        limit: "20.5 kB",
        gzip: true,
      },
      {
        path: "examples/soft-body/dist/assets/*.js",
        limit: "59.2 kB",
        gzip: true,
      },
    ]);
  });

  it("shares the Unicode class lookup with the embedding algorithm", () => {
    expect(bidiClassOf).toBe(lookup);
  });

  it("adds JSDoc on new bidi exports and forbids any / ts-ignore in bidi sources", () => {
    const bidi = readFileSync(join(ROOT, "packages/text/src/bidi.ts"), "utf8");
    const classes = readFileSync(
      join(ROOT, "packages/text/src/bidi-classes.ts"),
      "utf8",
    );
    const lookupSource = readFileSync(
      join(ROOT, "packages/text/src/bidi-class-lookup.ts"),
      "utf8",
    );
    expect(lookupSource).toMatch(/\/\*\*[\s\S]*export function bidiClassOf/);
    expect(lookupSource).not.toMatch(/@ts-ignore|@ts-expect-error|\bany\b/);
    expect(bidi).toMatch(/\/\*\*[\s\S]*export function resolveParagraphLevels/);
    expect(bidi).toMatch(
      /\/\*\*[\s\S]*export function logicalIndicesInVisualOrder/,
    );
    expect(bidi).toMatch(/\/\*\*[\s\S]*export function shapeParagraphWithBidi/);
    expect(bidi).not.toMatch(/@ts-ignore|@ts-expect-error|\bany\b/);
    expect(classes).not.toMatch(/@ts-ignore|@ts-expect-error|\bany\b/);
  });

  it("does not close #1411 in the bidi sources", () => {
    const blob = [
      readFileSync(join(ROOT, "packages/text/src/bidi.ts"), "utf8"),
      readFileSync(join(ROOT, "packages/text/src/text-layout.ts"), "utf8"),
    ].join("\n");
    expect(blob).not.toMatch(/\b(Closes|Fixes|Resolves)\s+#1411\b/);
  });

  it("pins wasm the same way as harfbuzz.test.ts", () => {
    expect(createHash("sha256").update(wasm).digest("hex")).toBe(
      "508aa149f78663744e6ad3e513aaac1728688f77b53dad3c46160b150d2af102",
    );
  });
});
