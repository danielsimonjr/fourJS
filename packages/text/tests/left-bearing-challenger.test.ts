/**
 * Challenger checks for PR #1526 / #1525: `leftBearing` placement on every
 * `layoutText` path, plus the `applyAlignment` / `pushIdentityGlyphQuad`
 * refactor must not change any other number.
 *
 * Expected contract (issue #1525): `x0 = pen − leftBearing·scale` on plain,
 * wrapped, and shaped walks; quad width unchanged; line width stays the pen /
 * advance extent (not the ink bbox); bitmap atlases with the field omitted
 * match pre-#1521-size-fix output bit for bit.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  IdentityShapingEngine,
  buildGlyphAtlas,
  layoutText,
  type GlyphAtlas,
  type ShapingEngine,
  type TextAlign,
  type TextLayout,
  type TextLayoutOptions,
} from "../src/index.js";
import { createOpenTypeMsdfAtlas } from "../src/opentype.js";

const SIZE_LIMITS = JSON.parse(
  readFileSync(
    join(
      fileURLToPath(new URL(".", import.meta.url)),
      "../../../.size-limit.json",
    ),
    "utf8",
  ),
) as readonly { path: string; limit: string; gzip: boolean }[];

const LAYOUT_SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/text-layout.ts"),
  "utf8",
);

const INDEX_SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/index.ts"),
  "utf8",
);

const bitmap = buildGlyphAtlas();

function withBearing(
  atlas: GlyphAtlas,
  leftBearing: number | undefined,
): GlyphAtlas {
  return { ...atlas, leftBearing };
}

function shiftX(layout: TextLayout, dx: number): TextLayout {
  return {
    ...layout,
    quads: layout.quads.map((quad) => ({
      ...quad,
      x0: quad.x0 + dx,
      x1: quad.x1 + dx,
    })),
  };
}

function defined<T>(value: T | undefined, label: string): T {
  expect(value, label).toBeDefined();
  if (value === undefined) {
    throw new Error(label);
  }
  return value;
}

function layoutCases(
  atlas: GlyphAtlas,
  extra: TextLayoutOptions = { size: atlas.lineHeight },
): Array<{ name: string; text: string; options: TextLayoutOptions }> {
  const size = extra.size;
  const shaper = extra.shaper;
  const fontId = extra.fontId;
  const aligns: TextAlign[] = ["left", "center", "right"];
  const cases: Array<{
    name: string;
    text: string;
    options: TextLayoutOptions;
  }> = [];
  for (const align of aligns) {
    const base = { size, align, letterSpacing: extra.letterSpacing ?? 0 };
    const shaped =
      shaper && fontId ? { shaper, fontId, direction: extra.direction } : {};
    cases.push({
      name: `plain ${align}`,
      text: "AB C",
      options: { ...base, ...shaped },
    });
    cases.push({
      name: `explicit \\\\n ${align}`,
      text: "AB\nC",
      options: { ...base, ...shaped },
    });
    cases.push({
      name: `wrapWidth no-op ${align}`,
      text: "AB C",
      options: { ...base, ...shaped, wrapWidth: Number.POSITIVE_INFINITY },
    });
    cases.push({
      name: `word wrap ${align}`,
      text: "hello world",
      options: { ...base, ...shaped, wrapWidth: atlas.cellWidth * size * 3 },
    });
    cases.push({
      name: `wrap + newline ${align}`,
      text: "aa bb\ncc",
      options: { ...base, ...shaped, wrapWidth: atlas.cellWidth * size * 4 },
    });
    cases.push({
      name: `spaces/blank ${align}`,
      text: "A  B",
      options: { ...base, ...shaped },
    });
    cases.push({
      name: `fallback glyph ${align}`,
      text: "A€B",
      options: { ...base, ...shaped },
    });
  }
  return cases;
}

function expectUniformBearingShift(
  atlas: GlyphAtlas,
  text: string,
  options: TextLayoutOptions,
  leftBearing: number,
  label = text,
): void {
  const scale = options.size / atlas.lineHeight;
  const dx = -leftBearing * scale;
  const none = layoutText(text, withBearing(atlas, undefined), options);
  const zero = layoutText(text, withBearing(atlas, 0), options);
  const shifted = layoutText(text, withBearing(atlas, leftBearing), options);
  expect(zero, "leftBearing 0 must match an omitted field").toEqual(none);
  expect(shifted.width).toBe(none.width);
  expect(shifted.height).toBe(none.height);
  expect(shifted.lineCount).toBe(none.lineCount);
  expect(shifted.quads).toHaveLength(none.quads.length);
  shifted.quads.forEach((quad, i) => {
    const baseline = defined(none.quads[i], `baseline quad ${i} of ${label}`);
    expect(quad.x0, `x0 ${label}`).toBeCloseTo(baseline.x0 + dx, 12);
    expect(quad.x1, `x1 ${label}`).toBeCloseTo(baseline.x1 + dx, 12);
    expect(quad.y0).toBe(baseline.y0);
    expect(quad.y1).toBe(baseline.y1);
    expect(quad.u0).toBe(baseline.u0);
    expect(quad.v0).toBe(baseline.v0);
    expect(quad.u1).toBe(baseline.u1);
    expect(quad.v1).toBe(baseline.v1);
    expect(quad.cluster).toBe(baseline.cluster);
  });
}

describe("PR #1526 challenger: leftBearing on every layout path", () => {
  const bearing = 5;

  it("translates every identity-path quad by −leftBearing·scale and nothing else", () => {
    const shaper = new IdentityShapingEngine();
    const fontId = shaper.addFont(new Uint8Array());
    try {
      for (const size of [bitmap.lineHeight, bitmap.lineHeight / 2, 0.75]) {
        for (const letterSpacing of [0, 0.5, -0.25]) {
          for (const shaped of [false, true]) {
            const extra: TextLayoutOptions = shaped
              ? { size, letterSpacing, shaper, fontId }
              : { size, letterSpacing };
            for (const { name, text, options } of layoutCases(bitmap, extra)) {
              expectUniformBearingShift(bitmap, text, options, bearing, name);
            }
            expectUniformBearingShift(
              bitmap,
              "abc",
              shaped
                ? { size, shaper, fontId, direction: "rtl", align: "left" }
                : { size, align: "left" },
              bearing,
            );
            expectUniformBearingShift(
              bitmap,
              "ab\ncd",
              shaped
                ? {
                    size,
                    shaper,
                    fontId,
                    direction: "rtl",
                    align: "center",
                    wrapWidth: bitmap.cellWidth * size * 8,
                  }
                : {
                    size,
                    align: "right",
                    wrapWidth: bitmap.cellWidth * size * 8,
                  },
              bearing,
            );
          }
        }
      }
    } finally {
      shaper.dispose();
    }
  });

  it("applies the same −leftBearing·scale to non-identity shaped quads (entry.width, offsetX, RTL)", () => {
    const original = bitmap;
    const atlas: GlyphAtlas = {
      ...original,
      glyphs: new Map(original.glyphs).set("A", {
        ...defined(original.glyphs.get("A"), "builtin A"),
        width: 3,
        advance: 11,
      }),
      glyphsById: new Map(original.glyphsById),
    };
    defined(atlas.glyphsById, "glyphsById").set(
      65,
      defined(atlas.glyphs.get("A"), "atlas A"),
    );

    class Runs implements ShapingEngine {
      readonly name = "challenger-non-identity";
      readonly version = "1";
      addFont(): string {
        return "font";
      }
      removeFont(): void {}
      dispose(): void {}
      shape() {
        return [
          {
            script: "latn",
            direction: "ltr" as const,
            glyphs: [
              {
                glyphId: 65,
                cluster: 0,
                advanceX: 600,
                advanceY: 0,
                offsetX: 100,
                offsetY: 0,
              },
            ],
          },
          {
            script: "arab",
            direction: "rtl" as const,
            glyphs: [
              {
                glyphId: 66,
                cluster: 2,
                advanceX: 500,
                advanceY: 0,
                offsetX: 0,
                offsetY: 0,
              },
              {
                glyphId: 67,
                cluster: 3,
                advanceX: 400,
                advanceY: 0,
                offsetX: 50,
                offsetY: 0,
              },
            ],
          },
        ];
      }
    }
    const shaper = new Runs();
    const size = 2;
    const options: TextLayoutOptions = { size, shaper, fontId: "font" };
    const none = layoutText("fiab", withBearing(atlas, undefined), options);
    const withLb = layoutText("fiab", withBearing(atlas, 8), options);
    const scale = size / atlas.lineHeight;
    const dx = -8 * scale;
    expect(withLb.width).toBe(none.width);
    expect(withLb.lineCount).toBe(none.lineCount);
    expect(withLb.quads.map((q) => q.cluster)).toEqual(
      none.quads.map((q) => q.cluster),
    );
    const first = defined(withLb.quads[0], "non-identity first quad");
    const glyphA = defined(atlas.glyphs.get("A"), "glyph A");
    expect(first.x1 - first.x0).toBeCloseTo(glyphA.width * scale, 12);
    expect(first.x1 - first.x0).not.toBeCloseTo(atlas.cellWidth * scale, 12);
    withLb.quads.forEach((quad, i) => {
      const baseline = defined(none.quads[i], `none quad ${i}`);
      expect(quad.x0).toBeCloseTo(baseline.x0 + dx, 12);
      expect(quad.x1).toBeCloseTo(baseline.x1 + dx, 12);
      expect(quad.y0).toBe(baseline.y0);
      expect(quad.u0).toBe(baseline.u0);
    });

    for (const align of ["left", "center", "right"] as const) {
      expectUniformBearingShift(
        atlas,
        "fiab\nfiab",
        { size, shaper, fontId: "font", align, wrapWidth: 4 },
        8,
      );
    }
  });

  it("does not let leftBearing change wrap decisions or reported line width", () => {
    const text = "hello world";
    const size = bitmap.lineHeight;
    const wrapWidth = bitmap.cellWidth * 3;
    const none = layoutText(text, bitmap, { size, wrapWidth, align: "center" });
    const withLb = layoutText(text, withBearing(bitmap, 40), {
      size,
      wrapWidth,
      align: "center",
    });
    expect(withLb.lineCount).toBe(none.lineCount);
    expect(withLb.width).toBe(none.width);
    expect(withLb.width).toBe(wrapWidth);
    const inkMin = Math.min(...withLb.quads.map((q) => q.x0));
    expect(inkMin).toBeLessThan(0);
    expect(inkMin).toBe(-40);

    const wideA = {
      ...bitmap,
      glyphs: new Map(bitmap.glyphs).set("A", {
        ...defined(bitmap.glyphs.get("A"), "bitmap A"),
        advance: 10,
      }),
    };
    const hanging = layoutText("A", withBearing(wideA, 40), {
      size: wideA.lineHeight,
      align: "right",
    });
    expect(hanging.width).toBe(10);
    const hangingQuad = defined(hanging.quads[0], "hanging A");
    expect(hangingQuad.x0).toBe(-40);
    expect(hangingQuad.x1).toBe(-40 + wideA.cellWidth);
    expect(hanging.width).not.toBe(hangingQuad.x1 - hangingQuad.x0);
  });
});

describe("PR #1526 challenger: OpenType MSDF scale and paths", () => {
  const fontBytes = new Uint8Array(
    readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/NotoSans-Regular.ttf",
        import.meta.url,
      ),
    ),
  );
  const atlas = createOpenTypeMsdfAtlas(fontBytes, {
    characters: "Jhello \nW",
    pixelsPerEm: 32,
    distanceRange: 2,
  });

  it("scales leftBearing when size !== lineHeight on plain, wrapped, and identity-shaped paths", () => {
    const leftBearing = defined(atlas.leftBearing, "OpenType leftBearing");
    expect(leftBearing).toBeGreaterThan(0);
    const size = atlas.lineHeight / 4;
    const scale = size / atlas.lineHeight;
    const expectedX0 = -leftBearing * scale;
    const expectJ = (layout: TextLayout, label: string) => {
      const quad = defined(layout.quads[0], label);
      expect(quad.x0, label).toBe(expectedX0);
      expect(quad.x1 - quad.x0, label).toBe(atlas.cellWidth * scale);
    };
    expectJ(layoutText("J", atlas, { size }), "plain");
    expectJ(
      layoutText("J", atlas, { size, wrapWidth: size * atlas.cellWidth * 8 }),
      "wrapped",
    );
    expectJ(
      layoutText("hello J", atlas, {
        size,
        wrapWidth: defined(atlas.glyphs.get("h"), "h").advance * scale * 3,
        align: "right",
      }),
      "word-wrap right",
    );
    const shaper = new IdentityShapingEngine();
    const fontId = shaper.addFont(fontBytes);
    try {
      expectJ(
        layoutText("J", atlas, { size, shaper, fontId }),
        "identity-shaped",
      );
      expectJ(
        layoutText("J\nJ", atlas, {
          size,
          shaper,
          fontId,
          align: "center",
          wrapWidth: size * atlas.cellWidth * 8,
        }),
        "identity-shaped wrap+newline center",
      );
      const rtl = layoutText("J", atlas, {
        size,
        shaper,
        fontId,
        direction: "rtl",
      });
      expect(defined(rtl.quads[0], "rtl J").x0).toBe(expectedX0);
    } finally {
      shaper.dispose();
    }
  });

  it("keeps reported width on the advance, so negative LSB hangs left of the alignment box", () => {
    const size = atlas.lineHeight;
    const j = defined(atlas.glyphs.get("J"), "J");
    const leftBearing = defined(atlas.leftBearing, "leftBearing");
    const layout = layoutText("J", atlas, { size, align: "right" });
    expect(layout.width).toBe(j.advance);
    const quad = defined(layout.quads[0], "J quad");
    expect(quad.x0).toBe(-leftBearing);
    expect(quad.x1).toBe(-leftBearing + atlas.cellWidth);
    expect(layout.width).not.toBe(quad.x1 - quad.x0);
    const two = layoutText("J\nW", atlas, { size, align: "center" });
    const noBearing = layoutText("J\nW", withBearing(atlas, 0), {
      size,
      align: "center",
    });
    expect(two.width).toBe(noBearing.width);
    expect(two.lineCount).toBe(2);
    expect(two).toEqual(shiftX(noBearing, -leftBearing));
  });
});

describe("PR #1526 challenger: size-limit, exports, typing", () => {
  it("does not raise any .size-limit.json threshold", () => {
    expect(SIZE_LIMITS).toEqual([
      {
        path: "examples/first-2d-scene/dist/assets/*.js",
        limit: "150 kB",
        gzip: true,
      },
      {
        path: "examples/first-3d-scene/dist/assets/*.js",
        limit: "60.64 kB",
        gzip: true,
      },
      {
        path: "examples/particles-demo/dist/assets/*.js",
        limit: "60.5 kB",
        gzip: true,
      },
      {
        path: "examples/ui-demo/dist/assets/*.js",
        limit: "69.4 kB",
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
        limit: "20.0 kB",
        gzip: true,
      },
      {
        path: "examples/soft-body/dist/assets/*.js",
        limit: "58.7 kB",
        gzip: true,
      },
    ]);
  });

  it("does not export the shared helpers, and they stay untyped-escape free", () => {
    expect(INDEX_SRC).not.toMatch(
      /pushIdentityGlyphQuad|scaledLeftBearing|applyAlignment/,
    );
    expect(LAYOUT_SRC).not.toMatch(/@ts-ignore|@ts-expect-error|\bany\b/);
  });
});
