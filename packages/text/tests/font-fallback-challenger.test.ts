/**
 * Challenger checks for PR #1532 / #1411b: ordered multi-font fallback.
 * These tests do not patch implementation. Failures are the report.
 */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  existsSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "opentype.js/dist/opentype.mjs";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import {
  buildGlyphAtlas,
  layoutText,
  type GlyphAtlas,
  type GlyphAtlasEntry,
} from "../src/index.js";
import { createOpenTypeMsdfAtlas } from "../src/opentype.js";
import { shapeParagraphWithBidi } from "../src/bidi.js";
import {
  isCombiningMarkCodePoint,
  resolveShapeFontIds,
  segmentTextByFontCoverage,
} from "../src/shaping.js";

const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);

const fontBytes = (name: string) =>
  readFileSync(
    new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
  );

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const GEOMETRY = "noto-geometry.ttf";
const LATIN = "NotoSans-Regular.ttf";
const ARABIC = "NotoSansArabic-Regular.ttf";
const CUBIC = "cubic-test.otf";

function fontArrayBuffer(name: string): ArrayBuffer {
  const bytes = fontBytes(name);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

function cmapGlyphId(fontName: string, codePoint: number): number {
  const font = parse(fontArrayBuffer(fontName));
  return font.charToGlyphIndex(String.fromCodePoint(codePoint));
}

function cmapCodePoints(fontName: string): Set<number> {
  const font = parse(fontArrayBuffer(fontName));
  const covered = new Set<number>();
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    const unicodes = glyph.unicodes ?? [];
    for (const code of unicodes) {
      if (code) covered.add(code);
    }
  }
  return covered;
}

async function engineWithFonts(names: readonly string[]) {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  const fontIds = names.map((name) => engine.addFont(fontBytes(name)));
  return { engine, fontIds };
}

function defined<T>(value: T | undefined, label: string): T {
  expect(value, label).toBeDefined();
  if (value === undefined) {
    throw new Error(label);
  }
  return value;
}

const ink = (advance = 1000): GlyphAtlasEntry => ({
  char: "",
  u0: 0.1,
  v0: 0.1,
  u1: 0.2,
  v1: 0.2,
  advance,
  blank: false,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
});

describe("challenger #1411b (a) cmap-ordered fallback with real HarfBuzz", () => {
  it("keeps every primary-cmap code point on the primary font and glyph id", async () => {
    const { engine, fontIds } = await engineWithFonts([GEOMETRY, LATIN, CUBIC]);
    try {
      const [geoId, latinId] = fontIds;
      expect(geoId).toBeDefined();
      expect(latinId).toBeDefined();
      const primaryCmap = cmapCodePoints(GEOMETRY);
      expect(primaryCmap.size).toBeGreaterThan(0);
      for (const codePoint of primaryCmap) {
        const text = String.fromCodePoint(codePoint);
        const chained = engine.shape({
          text,
          fontId: defined(geoId, "geometry font"),
          fontIds,
          features: { liga: 1 },
        });
        const solo = engine.shape({
          text,
          fontId: defined(geoId, "geometry font"),
          features: { liga: 1 },
        });
        const chainedGlyph = chained[0]?.glyphs[0];
        const soloGlyph = solo[0]?.glyphs[0];
        expect(chainedGlyph?.glyphId, `U+${codePoint.toString(16)}`).toBe(
          soloGlyph?.glyphId,
        );
        expect(chainedGlyph?.fontId, `U+${codePoint.toString(16)}`).toBe(geoId);
        expect(cmapGlyphId(GEOMETRY, codePoint)).not.toBe(0);
        expect(chainedGlyph?.glyphId).not.toBe(0);
      }
    } finally {
      engine.dispose();
    }
  });

  it("uses font 2, not font 3, when only fonts 2 and 3 cover the code point", async () => {
    // C (U+0043) is missing from noto-geometry, present in NotoSans and cubic-test.
    expect(cmapGlyphId(GEOMETRY, 0x43)).toBe(0);
    expect(cmapGlyphId(LATIN, 0x43)).not.toBe(0);
    expect(cmapGlyphId(CUBIC, 0x43)).not.toBe(0);
    const { engine, fontIds } = await engineWithFonts([GEOMETRY, LATIN, CUBIC]);
    try {
      const [geoId, latinId, cubicId] = fontIds;
      const shaped = engine.shape({
        text: "C",
        fontId: defined(geoId, "geometry font"),
        fontIds,
      });
      const glyph = shaped[0]?.glyphs[0];
      expect(glyph?.fontId).toBe(latinId);
      expect(glyph?.fontId).not.toBe(cubicId);
      expect(glyph?.glyphId).toBe(
        engine.shape({ text: "C", fontId: defined(latinId, "latin font") })[0]
          ?.glyphs[0]?.glyphId,
      );
      expect(glyph?.glyphId).toBe(cmapGlyphId(LATIN, 0x43));
    } finally {
      engine.dispose();
    }
  });

  it("matches independent cmap coverage, not glyph-0-after-GSUB, for Latin ligatures", async () => {
    const { engine, fontIds } = await engineWithFonts([LATIN, ARABIC]);
    try {
      const [latinId, arabicId] = fontIds;
      expect(cmapGlyphId(LATIN, 0x66)).not.toBe(0);
      expect(cmapGlyphId(LATIN, 0x69)).not.toBe(0);
      const liga = engine.shape({
        text: "fi",
        fontId: defined(latinId, "latin font"),
        fontIds,
        features: { liga: 1 },
      });
      expect(liga[0]?.glyphs.every((g) => g.fontId === latinId)).toBe(true);
      expect(liga[0]?.glyphs.some((g) => g.glyphId === 0)).toBe(false);
      const split = engine.shape({
        text: "f\u0628i",
        fontId: defined(latinId, "latin font"),
        fontIds,
        features: { liga: 1 },
      });
      const fonts = split[0]?.glyphs.map((g) => g.fontId);
      expect(fonts?.[0]).toBe(latinId);
      expect(fonts?.[1]).toBe(arabicId);
      expect(fonts?.[2]).toBe(latinId);
      expect(split[0]?.glyphs).toHaveLength(3);
    } finally {
      engine.dispose();
    }
  });

  it("does not treat a cmap hit as missing just because a later font also maps it", async () => {
    expect(cmapGlyphId(GEOMETRY, 0x42)).not.toBe(0);
    expect(cmapGlyphId(LATIN, 0x42)).not.toBe(0);
    const { engine, fontIds } = await engineWithFonts([GEOMETRY, LATIN]);
    try {
      const [geoId, latinId] = fontIds;
      const glyph = engine.shape({
        text: "B",
        fontId: defined(geoId, "geometry font"),
        fontIds,
      })[0]?.glyphs[0];
      expect(glyph?.fontId).toBe(geoId);
      expect(glyph?.fontId).not.toBe(latinId);
      expect(glyph?.glyphId).toBe(
        engine.shape({ text: "B", fontId: defined(geoId, "geometry font") })[0]
          ?.glyphs[0]?.glyphId,
      );
    } finally {
      engine.dispose();
    }
  });
});

describe("challenger #1411b (b) grapheme clusters vs NSM-only marks", () => {
  const fonts = ["primary", "secondary"] as const;

  function fontsOf(text: string, covered: ReadonlySet<number>): string[] {
    return segmentTextByFontCoverage(text, fonts, (_id, cp) =>
      _id === "primary" ? covered.has(cp) : true,
    ).map((s) => s.fontId);
  }

  function graphemeBounds(text: string): Array<[number, number]> {
    const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
    return [...segmenter.segment(text)].map((part) => [
      part.index,
      part.index + part.segment.length,
    ]);
  }

  function assertUnsplitGraphemes(text: string, covered: ReadonlySet<number>) {
    const segments = segmentTextByFontCoverage(text, fonts, (id, cp) =>
      id === "primary" ? covered.has(cp) : true,
    );
    for (const [start, end] of graphemeBounds(text)) {
      const overlapping = segments.filter(
        (s) => s.start < end && s.end > start,
      );
      const fontIds = new Set(overlapping.map((s) => s.fontId));
      expect(
        fontIds.size,
        `grapheme ${JSON.stringify(text.slice(start, end))} split ${JSON.stringify(overlapping)}`,
      ).toBe(1);
    }
  }

  it("isCombiningMarkCodePoint is only UAX #9 NSM, which drops Mc / ZWJ / modifiers", () => {
    expect(isCombiningMarkCodePoint(0x0301)).toBe(true);
    expect(isCombiningMarkCodePoint(0x093e)).toBe(false);
    expect(isCombiningMarkCodePoint(0x0940)).toBe(false);
    expect(isCombiningMarkCodePoint(0x200d)).toBe(false);
    expect(isCombiningMarkCodePoint(0x200c)).toBe(false);
    expect(isCombiningMarkCodePoint(0x1f3fb)).toBe(false);
    expect(isCombiningMarkCodePoint(0x1f1fa)).toBe(false);
  });

  it("keeps a Devanagari spacing combining mark (Mc) with its base's font", () => {
    const text = "\u0915\u093e\u0915\u0940";
    const covered = new Set([0x0915]);
    assertUnsplitGraphemes(text, covered);
    expect(new Set(fontsOf(text, covered)).size).toBe(1);
  });

  it("keeps ZWJ/ZWNJ with the adjacent bases of a grapheme", () => {
    const zwj = "\u0915\u200d\u0915";
    const zwnj = "\u0915\u200c\u0915";
    const covered = new Set([0x0915]);
    assertUnsplitGraphemes(zwj, covered);
    assertUnsplitGraphemes(zwnj, covered);
  });

  it("keeps variation selectors with the base even when coverage would prefer the second font", () => {
    const vs16 = "A\uFE0F";
    const vs17 = "A\u{E0100}";
    const covered = new Set([0x41]);
    assertUnsplitGraphemes(vs16, covered);
    assertUnsplitGraphemes(vs17, covered);
  });

  it("keeps an emoji modifier and regional-indicator pair in one font", () => {
    const modified = "\u{1F44D}\u{1F3FB}";
    const flag = "\u{1F1FA}\u{1F1F8}";
    assertUnsplitGraphemes(modified, new Set([0x1f44d]));
    assertUnsplitGraphemes(flag, new Set([0x1f1fa]));
    expect(fontsOf(flag, new Set([0x1f1fa]))[0]).toBe("primary");
    expect(new Set(fontsOf(flag, new Set([0x1f1fa]))).size).toBe(1);
  });

  it("treats a surrogate-pair base as one code point, not two UTF-16 units", () => {
    const text = "\u{1F600}A";
    const segments = segmentTextByFontCoverage(text, fonts, (id, cp) =>
      id === "primary" ? cp === 0x1f600 : true,
    );
    expect(segments[0]?.end).toBe(2);
    expect(text.codePointAt(0)).toBe(0x1f600);
    assertUnsplitGraphemes(text, new Set([0x1f600]));
  });

  it("does not throw on a leading combining mark with no base", () => {
    const text = "\u0301A";
    expect(() =>
      segmentTextByFontCoverage(text, fonts, (id, cp) =>
        id === "primary" ? cp === 0x41 : true,
      ),
    ).not.toThrow();
    const segments = segmentTextByFontCoverage(text, fonts, (id, cp) =>
      id === "primary" ? cp === 0x41 : true,
    );
    expect(segments[0]?.start).toBe(0);
    expect(graphemeBounds(text).length).toBeGreaterThan(0);
  });
});

describe("challenger #1411b (c) production atlas + single-font golden", () => {
  it("fills glyphsByFontId from a public atlas builder for a two-font chain", async () => {
    const builders = [
      readFileSync(join(ROOT, "packages/text/src/opentype.ts"), "utf8"),
      readFileSync(join(ROOT, "packages/text/src/sdf-atlas.ts"), "utf8"),
      readFileSync(join(ROOT, "packages/text/src/msdf-atlas.ts"), "utf8"),
      readFileSync(
        join(ROOT, "packages/text/src/harfbuzz/harfbuzz-shaping-engine.ts"),
        "utf8",
      ),
    ].join("\n");
    expect(
      builders,
      "a production atlas builder must assign glyphsByFontId, not only declare the field",
    ).toMatch(/glyphsByFontId\s*:/);

    const { engine, fontIds } = await engineWithFonts([GEOMETRY, LATIN]);
    try {
      const [geoId, latinId] = fontIds;
      const atlas = createOpenTypeMsdfAtlas(fontBytes(GEOMETRY), {
        characters: "BC",
        pixelsPerEm: 8,
        // noto-geometry has no cmap for C; pack Latin so the C cell is real ink.
        primaryFontId: defined(geoId, "geometry font"),
        fontChain: [
          {
            bytes: fontBytes(LATIN),
            fontId: defined(latinId, "latin font"),
          },
        ],
      });
      expect(atlas.glyphsByFontId).toBeDefined();
      const layout = layoutText("BC", atlas, {
        size: 1,
        shaper: engine,
        fontId: geoId,
        fontIds,
      });
      expect(layout.quads).toHaveLength(2);
      const cQuad = layout.quads[1];
      expect(cQuad?.u0).not.toBe(atlas.fallback.u0);
      expect(cQuad?.u1).not.toBe(atlas.fallback.u1);
      expect(defined(latinId, "latin font")).toBeTruthy();
    } finally {
      engine.dispose();
    }
  });

  it("does not silently draw fallback when glyphsById has the glyph but glyphsByFontId omits the font", async () => {
    const { engine, fontIds } = await engineWithFonts([LATIN, ARABIC]);
    try {
      const [latinId] = fontIds;
      const atlas = createOpenTypeMsdfAtlas(fontBytes(LATIN), {
        characters: "A",
        pixelsPerEm: 8,
      });
      expect(atlas.glyphsById?.size).toBeGreaterThan(0);
      expect(atlas.glyphsByFontId).toBeUndefined();
      const glyphId = engine.shape({
        text: "A",
        fontId: defined(latinId, "latin font"),
        fontIds,
      })[0]?.glyphs[0]?.glyphId;
      expect(glyphId).toBeDefined();
      const layout = layoutText("A", atlas, {
        size: 1,
        shaper: engine,
        fontId: latinId,
        fontIds,
      });
      const byId = atlas.glyphsById?.get(defined(glyphId, "shaped A"));
      expect(byId).toBeDefined();
      expect(layout.quads[0]?.u0).toBe(byId?.u0);
      expect(layout.quads[0]?.u0).not.toBe(atlas.fallback.u0);
    } finally {
      engine.dispose();
    }
  });

  it("matches omitted fontIds byte-for-byte when fontIds is length 1 or empty", async () => {
    const { engine, fontIds } = await engineWithFonts([LATIN]);
    try {
      const fontId = defined(fontIds[0], "single font");
      const text = "Hello fi";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const options = {
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 as const, kern: 1 as const },
      };
      const omitted = layoutText(text, atlas, options);
      const listed = layoutText(text, atlas, { ...options, fontIds: [fontId] });
      const empty = layoutText(text, atlas, { ...options, fontIds: [] });
      expect(JSON.stringify(listed)).toBe(JSON.stringify(omitted));
      expect(JSON.stringify(empty)).toBe(JSON.stringify(omitted));
      const shapeOmitted = engine.shape({
        text,
        fontId,
        features: options.features,
      });
      const shapeListed = engine.shape({
        text,
        fontId,
        fontIds: [fontId],
        features: options.features,
      });
      const shapeEmpty = engine.shape({
        text,
        fontId,
        fontIds: [],
        features: options.features,
      });
      expect(JSON.stringify(shapeListed)).toBe(JSON.stringify(shapeOmitted));
      expect(JSON.stringify(shapeEmpty)).toBe(JSON.stringify(shapeOmitted));
    } finally {
      engine.dispose();
    }
  });
});

describe("challenger #1411b (d) DerivedBidiClass must stay off the bitmap bundle", () => {
  it("does not import bidi-class-lookup from shaping.ts used by the bitmap barrel", () => {
    const shaping = readFileSync(
      join(ROOT, "packages/text/src/shaping.ts"),
      "utf8",
    );
    const index = readFileSync(
      join(ROOT, "packages/text/src/index.ts"),
      "utf8",
    );
    expect(index).toMatch(/from "\.\/shaping-types\.js"/);
    expect(index).not.toMatch(/from "\.\/shaping\.js"/);
    expect(shaping).not.toMatch(/bidi-class-lookup/);
    expect(shaping).not.toMatch(/bidi-classes/);
  });

  it("keeps the DerivedBidiClass table out of a tree-shaken bitmap barrel", () => {
    const distDir = join(ROOT, "examples/ui-demo/dist/assets");
    const scan = (source: string) =>
      source.includes("BIDI_CLASS_RANGES") ||
      source.includes("DerivedBidiClass") ||
      source.includes(String(0xe0100)) ||
      /start:\s*917760/.test(source);

    const dir = mkdtempSync(join(tmpdir(), "fourjs-text-bitmap-"));
    const outfile = join(dir, "bitmap.js");
    try {
      const bundled = spawnSync(
        "bun",
        [
          "build",
          join(ROOT, "packages/text/src/index.ts"),
          "--outfile",
          outfile,
          "--minify",
          "--target=browser",
          "--external=@fourjs/core",
          "--external=@fourjs/math",
          "--external=@fourjs/geometry",
        ],
        { encoding: "utf8" },
      );
      expect(bundled.status, bundled.stderr).toBe(0);
      const barrel = readFileSync(outfile, "utf8");
      expect(
        scan(barrel),
        "DerivedBidiClass leaked into @fourjs/text barrel",
      ).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    if (existsSync(distDir)) {
      const files = readdirSync(distDir).filter((name) => name.endsWith(".js"));
      const haystack = files
        .map((name) => readFileSync(join(distDir, name), "utf8"))
        .join("\n");
      expect(scan(haystack), "DerivedBidiClass leaked into ui-demo").toBe(
        false,
      );
    }
  });
});

describe("challenger #1411b (e) bidi + fallback + errors + bearing", () => {
  it("shapes Arabic in a Latin-primary paragraph with monotonic x and one bearing per glyph", async () => {
    const { engine, fontIds } = await engineWithFonts([LATIN, ARABIC]);
    try {
      const [latinId, arabicId] = fontIds;
      const text = "Hi \u0628\u0627";
      const latinGlyphs = new Map<number, GlyphAtlasEntry>();
      const arabicGlyphs = new Map<number, GlyphAtlasEntry>();
      const runs = shapeParagraphWithBidi(engine, {
        text,
        fontId: defined(latinId, "latin font"),
        fontIds,
        features: { liga: 1 },
      });
      for (const run of runs) {
        for (const g of run.glyphs) {
          const entry = ink(g.advanceX);
          if (g.fontId === arabicId) arabicGlyphs.set(g.glyphId, entry);
          else latinGlyphs.set(g.glyphId, entry);
        }
      }
      const atlas: GlyphAtlas = {
        ...buildGlyphAtlas(),
        glyphsById: new Map(),
        glyphsByFontId: new Map([
          [defined(latinId, "latin font"), latinGlyphs],
          [defined(arabicId, "arabic font"), arabicGlyphs],
        ]),
        leftBearing: 4,
      };
      const layout = layoutText(text, atlas, {
        size: 1,
        shaper: engine,
        fontId: latinId,
        fontIds,
        paragraphBidi: shapeParagraphWithBidi,
        features: { liga: 1 },
      });
      expect(layout.quads.length).toBeGreaterThan(2);
      const xs = layout.quads.map((q) => q.x0);
      for (let i = 1; i < xs.length; i += 1) {
        expect(defined(xs[i], "x")).toBeGreaterThan(
          defined(xs[i - 1], "previous x"),
        );
      }
      const scale = 1 / atlas.lineHeight;
      const bearing = 4 * scale;
      expect(xs[0]).toBeCloseTo(-bearing, 5);
      const shaped = engine.shape({
        text,
        fontId: defined(latinId, "latin font"),
        fontIds,
        features: { liga: 1 },
      });
      expect(shaped[0]?.glyphs.some((g) => g.fontId === arabicId)).toBe(true);
      expect(shaped[0]?.glyphs.some((g) => g.fontId === latinId)).toBe(true);
    } finally {
      engine.dispose();
    }
  });

  it("shapes Latin in an Arabic-primary paragraph without dropping Latin glyph ids", async () => {
    const { engine, fontIds } = await engineWithFonts([ARABIC, LATIN]);
    try {
      const [arabicId, latinId] = fontIds;
      const text = "\u0628 Hi";
      const shaped = engine.shape({
        text,
        fontId: defined(arabicId, "arabic font"),
        fontIds,
        features: { liga: 1 },
      });
      const fonts = shaped[0]?.glyphs.map((g) => g.fontId);
      expect(fonts?.includes(latinId)).toBe(true);
      expect(fonts?.includes(arabicId)).toBe(true);
      const latinGlyph = shaped[0]?.glyphs.find((g) => g.fontId === latinId);
      expect(latinGlyph?.glyphId).toBe(
        engine.shape({ text: "H", fontId: defined(latinId, "latin font") })[0]
          ?.glyphs[0]?.glyphId,
      );
    } finally {
      engine.dispose();
    }
  });

  it("surfaces a clear layoutText error when fontIds[0] !== fontId", async () => {
    const { engine, fontIds } = await engineWithFonts([LATIN, ARABIC]);
    try {
      const [latinId, arabicId] = fontIds;
      expect(() =>
        resolveShapeFontIds({
          text: "A",
          fontId: defined(latinId, "latin font"),
          fontIds: [
            defined(arabicId, "arabic font"),
            defined(latinId, "latin font"),
          ],
        }),
      ).toThrow(/fontIds\[0\] must equal fontId/);
      expect(() =>
        layoutText("A", buildGlyphAtlas(), {
          size: 1,
          shaper: engine,
          fontId: latinId,
          fontIds: [
            defined(arabicId, "arabic font"),
            defined(latinId, "latin font"),
          ],
        }),
      ).toThrow(/fontIds\[0\] must equal fontId/);
    } finally {
      engine.dispose();
    }
  });
});

describe("challenger #1411b (f) docs and hidden casts", () => {
  it("does not leave the validateShapingDirection JSDoc on isCombiningMarkCodePoint", () => {
    const shaping = readFileSync(
      join(ROOT, "packages/text/src/shaping.ts"),
      "utf8",
    );
    const shapingTypes = readFileSync(
      join(ROOT, "packages/text/src/shaping-types.ts"),
      "utf8",
    );
    expect(shaping).not.toMatch(
      /Throws when `direction` is not supported[\s\S]{0,400}export function isCombiningMarkCodePoint/,
    );
    expect(shapingTypes).toMatch(
      /\/\*\*[\s\S]*?Throws when `direction` is not supported[\s\S]*?\*\/\s*export function validateShapingDirection/,
    );
  });

  it("documents new public fallback exports", () => {
    const shaping = readFileSync(
      join(ROOT, "packages/text/src/shaping.ts"),
      "utf8",
    );
    const shapingTypes = readFileSync(
      join(ROOT, "packages/text/src/shaping-types.ts"),
      "utf8",
    );
    const coverage = readFileSync(
      join(ROOT, "packages/text/src/font-coverage-segment.ts"),
      "utf8",
    );
    expect(shapingTypes).toMatch(
      /\/\*\*[\s\S]*?export interface FontCoverageSegment/,
    );
    expect(coverage).toMatch(
      /\/\*\*[\s\S]*?export function segmentTextByFontCoverage/,
    );
    expect(shapingTypes).toMatch(
      /\/\*\*[\s\S]*?export function resolveShapeFontIds/,
    );
    expect(shaping).toMatch(
      /\/\*\*[\s\S]*?export function isCombiningMarkCodePoint/,
    );
  });

  it("does not look up coverage through a non-null font handle that skips a missing id", () => {
    const engineSrc = readFileSync(
      join(ROOT, "packages/text/src/harfbuzz/harfbuzz-shaping-engine.ts"),
      "utf8",
    );
    expect(engineSrc).not.toMatch(
      /#glyphIdForCodePoint[\s\S]{0,240}#fonts\.get\(fontId\)!/,
    );
  });
});

describe("challenger #1411b outline path uses the glyph's font", () => {
  it("extracts the fallback font's outline, not the primary's glyph 0", async () => {
    const { engine, fontIds } = await engineWithFonts([GEOMETRY, LATIN]);
    try {
      const [geoId, latinId] = fontIds;
      const mixed = engine.paths({
        text: "C",
        fontId: defined(geoId, "geometry font"),
        fontIds,
      });
      const expected = engine.paths({
        text: "C",
        fontId: defined(latinId, "latin font"),
      });
      expect(mixed.length).toBe(expected.length);
      expect(mixed.length).toBeGreaterThan(0);
    } finally {
      engine.dispose();
    }
  });
});
