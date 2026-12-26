import { describe, expect, it } from "vitest";

import {
  BUILTIN_FONT,
  TypefaceFont,
  buildGlyphAtlas,
  createBitmapFont,
  glyphFor,
  glyphPixel,
  glyphToAscii,
  layoutText,
} from "../src/index.js";
import type {
  BitmapFont,
  BitmapFontOptions,
  GlyphAtlas,
} from "../src/index.js";

/**
 * The characters WP-3a.4 requires the built-in face to draw: every ASCII
 * letter, every digit, the space, and the punctuation a label needs.
 */
const REQUIRED = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;!?()-+=/",
);

/** RGBA of one texel of an atlas, addressed with row 0 at the **bottom**. */
function texel(
  atlas: GlyphAtlas,
  x: number,
  y: number,
): [number, number, number, number] {
  const at = (y * atlas.width + x) * 4;
  return [
    atlas.data[at] ?? -1,
    atlas.data[at + 1] ?? -1,
    atlas.data[at + 2] ?? -1,
    atlas.data[at + 3] ?? -1,
  ];
}

/** A glyph's pixels as `.`/`#` art over the whole cell, top row first. */
function cellToAscii(font: BitmapFont, char: string): string {
  const glyph = glyphFor(font, char);
  const lines: string[] = [];
  for (let y = 0; y < font.cellHeight; y += 1) {
    let line = "";
    for (let x = 0; x < font.cellWidth; x += 1) {
      line += glyphPixel(font, glyph, x, y) ? "#" : ".";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

describe("BUILTIN_FONT", () => {
  it("declares a self-consistent 6x12 monospace cell", () => {
    expect(BUILTIN_FONT.name).toBe("four-mono-6x12");
    expect(BUILTIN_FONT.cellWidth).toBe(6);
    expect(BUILTIN_FONT.cellHeight).toBe(12);
    expect(BUILTIN_FONT.glyphWidth).toBe(5);
    expect(BUILTIN_FONT.glyphTop).toBe(1);
    // The metrics have to close exactly, or a laid-out line and an atlas cell
    // would be different rectangles (see text-layout.ts).
    expect(BUILTIN_FONT.ascent + BUILTIN_FONT.descent).toBe(
      BUILTIN_FONT.cellHeight,
    );
    expect(BUILTIN_FONT.lineHeight).toBe(BUILTIN_FONT.cellHeight);
  });

  it("covers every printable ASCII code point, U+0020 to U+007E", () => {
    expect(BUILTIN_FONT.glyphs.size).toBe(95);
    for (let code = 0x20; code <= 0x7e; code += 1) {
      const char = String.fromCodePoint(code);
      const glyph = BUILTIN_FONT.glyphs.get(char);
      expect(glyph, `missing U+${code.toString(16)} (${char})`).toBeDefined();
      expect(glyph?.codePoint).toBe(code);
      expect(glyph?.char).toBe(char);
    }
  });

  it("iterates glyphs in ascending code-point order (§33)", () => {
    const codes = [...BUILTIN_FONT.glyphs.values()].map(
      (glyph) => glyph.codePoint,
    );
    expect(codes[0]).toBe(0x20);
    expect(codes.at(-1)).toBe(0x7e);
    for (let index = 1; index < codes.length; index += 1) {
      expect(codes[index]).toBe((codes[index - 1] ?? 0) + 1);
    }
  });

  it("draws every required character with a non-empty bitmap", () => {
    for (const char of REQUIRED) {
      const glyph = glyphFor(BUILTIN_FONT, char);
      expect(glyph.char, `${char} resolved to the fallback`).toBe(char);
      if (char === " ") {
        // The one deliberate exception: a space is blank by definition.
        expect(glyph.blank).toBe(true);
        continue;
      }
      expect(glyph.blank, `${char} has no ink`).toBe(false);
      expect(glyph.rows.some((row) => row !== 0)).toBe(true);
    }
  });

  it("gives every inked glyph in the face a distinct bitmap", () => {
    const seen = new Map<string, string>();
    for (const glyph of BUILTIN_FONT.glyphs.values()) {
      if (glyph.blank) {
        continue;
      }
      const key = glyph.rows.join(",");
      expect(
        seen.get(key),
        `${glyph.char} and ${seen.get(key) ?? ""} share a bitmap`,
      ).toBeUndefined();
      seen.set(key, glyph.char);
    }
    // 95 printable characters, of which exactly one (the space) is blank.
    expect(seen.size).toBe(94);
  });

  it("keeps the fallback box distinct from every covered glyph", () => {
    expect(BUILTIN_FONT.fallback.blank).toBe(false);
    expect(BUILTIN_FONT.fallback.codePoint).toBe(-1);
    expect(BUILTIN_FONT.fallback.char).toBe("");
    const key = BUILTIN_FONT.fallback.rows.join(",");
    for (const glyph of BUILTIN_FONT.glyphs.values()) {
      expect(glyph.rows.join(",")).not.toBe(key);
    }
  });

  it("resolves uncovered characters to the fallback box", () => {
    for (const char of ["é", "→", "\t", "\u0000", "😀", "€"]) {
      expect(glyphFor(BUILTIN_FONT, char)).toBe(BUILTIN_FONT.fallback);
    }
    expect(glyphToAscii(BUILTIN_FONT, BUILTIN_FONT.fallback)).toBe(
      [
        "#####",
        "#...#",
        "#...#",
        "#...#",
        "#...#",
        "#...#",
        "#####",
        ".....",
        ".....",
      ].join("\n"),
    );
  });

  // The readable copy of the encoded table in bitmap-font.ts: if a row string
  // there is edited by accident, these fail with a picture of the damage.
  it("draws the letterforms the encoded table claims", () => {
    expect(glyphToAscii(BUILTIN_FONT, glyphFor(BUILTIN_FONT, "A"))).toBe(
      [
        "..#..",
        ".#.#.",
        "#...#",
        "#...#",
        "#####",
        "#...#",
        "#...#",
        ".....",
        ".....",
      ].join("\n"),
    );
    expect(glyphToAscii(BUILTIN_FONT, glyphFor(BUILTIN_FONT, "H"))).toBe(
      [
        "#...#",
        "#...#",
        "#...#",
        "#####",
        "#...#",
        "#...#",
        "#...#",
        ".....",
        ".....",
      ].join("\n"),
    );
    expect(glyphToAscii(BUILTIN_FONT, glyphFor(BUILTIN_FONT, "T"))).toBe(
      [
        "#####",
        "..#..",
        "..#..",
        "..#..",
        "..#..",
        "..#..",
        "..#..",
        ".....",
        ".....",
      ].join("\n"),
    );
    // A descender: the tail occupies the two rows below the baseline.
    expect(glyphToAscii(BUILTIN_FONT, glyphFor(BUILTIN_FONT, "g"))).toBe(
      [
        ".....",
        ".....",
        ".####",
        "#...#",
        "#...#",
        "#...#",
        ".####",
        "....#",
        ".###.",
      ].join("\n"),
    );
  });

  it("places the cell's blank rows where the metrics say", () => {
    // Cell row 0 is headroom, rows 8-9 the descender band, 10-11 the line gap.
    // Column 5 is the inter-glyph gap and is clear in every glyph.
    expect(cellToAscii(BUILTIN_FONT, "H")).toBe(
      [
        "......",
        "#...#.",
        "#...#.",
        "#...#.",
        "#####.",
        "#...#.",
        "#...#.",
        "#...#.",
        "......",
        "......",
        "......",
        "......",
      ].join("\n"),
    );
    // The baseline sits under cell row 7, so a descender's ink is at rows 8-9.
    const g = glyphFor(BUILTIN_FONT, "g");
    expect(glyphPixel(BUILTIN_FONT, g, 4, 8)).toBe(true);
    expect(glyphPixel(BUILTIN_FONT, g, 1, 9)).toBe(true);
    expect(glyphPixel(BUILTIN_FONT, g, 1, 10)).toBe(false);
  });

  it("reads pixels outside the cell as clear rather than throwing", () => {
    const glyph = glyphFor(BUILTIN_FONT, "H");
    expect(glyphPixel(BUILTIN_FONT, glyph, -1, 1)).toBe(false);
    expect(glyphPixel(BUILTIN_FONT, glyph, 5, 1)).toBe(false);
    expect(glyphPixel(BUILTIN_FONT, glyph, 0, -1)).toBe(false);
    expect(glyphPixel(BUILTIN_FONT, glyph, 0, 12)).toBe(false);
  });

  it("is frozen, so no consumer can edit a shared face", () => {
    expect(Object.isFrozen(BUILTIN_FONT)).toBe(true);
    expect(Object.isFrozen(BUILTIN_FONT.fallback)).toBe(true);
    expect(Object.isFrozen(glyphFor(BUILTIN_FONT, "A").rows)).toBe(true);
  });
});

describe("createBitmapFont", () => {
  /** A 3 × 5 face covering exactly "A" and "B" — the smallest useful font. */
  const tiny = (): BitmapFontOptions => ({
    name: "tiny-3x5",
    cellWidth: 4,
    cellHeight: 5,
    glyphWidth: 3,
    glyphTop: 0,
    ascent: 5,
    firstCodePoint: 0x41,
    glyphs: ["25755", "65656"],
    fallback: "77777",
  });

  it("builds a face from an encoded table and derives its metrics", () => {
    const font = createBitmapFont(tiny());
    expect(font.name).toBe("tiny-3x5");
    expect(font.glyphs.size).toBe(2);
    expect(font.descent).toBe(0); // cellHeight − ascent
    expect(font.lineHeight).toBe(5);
    expect(glyphFor(font, "A").codePoint).toBe(0x41);
    expect(glyphFor(font, "B").codePoint).toBe(0x42);
    expect(glyphFor(font, "C")).toBe(font.fallback);
    expect(glyphToAscii(font, glyphFor(font, "A"))).toBe(
      [".#.", "#.#", "###", "#.#", "#.#"].join("\n"),
    );
  });

  it("packs and lays out a non-built-in face unchanged", () => {
    const font = createBitmapFont(tiny());
    const atlas = buildGlyphAtlas(font);
    expect(atlas.width).toBe(16);
    expect(atlas.height).toBe(8);
    expect(atlas.glyphs.size).toBe(2);
    expect(atlas.cellWidth).toBe(4);
    // Three cells side by side: A, B, and the fallback.
    expect([...atlas.glyphs.values()].map((entry) => entry.x)).toEqual([1, 6]);
    expect(atlas.fallback.x).toBe(11);

    const layout = layoutText("AB", atlas, { size: 5 });
    expect(layout.quads.map((quad) => quad.x0)).toEqual([0, 4]);
    expect(layout.quads[0]?.y0).toBe(0); // no descent in this face
    expect(layout.quads[0]?.y1).toBe(5);
  });

  it("rejects malformed metrics (§85)", () => {
    const bad =
      (patch: Partial<BitmapFontOptions>): (() => BitmapFont) =>
      () =>
        createBitmapFont({ ...tiny(), ...patch });
    expect(bad({ cellWidth: 0 })).toThrow(RangeError);
    expect(bad({ cellHeight: 2.5 })).toThrow(RangeError);
    expect(bad({ glyphWidth: 0 })).toThrow(RangeError);
    expect(bad({ glyphTop: -1 })).toThrow(RangeError);
    expect(bad({ ascent: Number.NaN })).toThrow(RangeError);
    expect(bad({ firstCodePoint: -1 })).toThrow(RangeError);
    // Six pixels do not fit in a five-bit base-32 digit.
    expect(bad({ glyphWidth: 6, cellWidth: 8 })).toThrow(/five bits/);
    // …nor may a letterform be wider than the cell that holds it.
    expect(bad({ glyphWidth: 5, cellWidth: 4 })).toThrow(/cellWidth/);
    expect(bad({ ascent: 9 })).toThrow(/fit inside the cell/);
    expect(bad({ glyphs: [] })).toThrow(/at least one glyph/);
    // Five encoded rows starting at cell row 1 overflow a five-pixel cell.
    expect(bad({ glyphTop: 1 })).toThrow(/overflow/);
  });

  it("rejects malformed row strings (§85)", () => {
    expect(() =>
      createBitmapFont({ ...tiny(), glyphs: ["25755", "6565"] }),
    ).toThrow(/same length/);
    expect(() =>
      createBitmapFont({ ...tiny(), glyphs: ["25755", "6565z"] }),
    ).toThrow(/base-32/);
    expect(() => createBitmapFont({ ...tiny(), fallback: "7777" })).toThrow(
      /same length/,
    );
  });

  it("ignores unused high bits for blank glyphs and fallback without losing advances", () => {
    const font = createBitmapFont({
      ...tiny(),
      glyphs: ["88888", "99999"],
      fallback: "ggggg",
    });
    const atlas = buildGlyphAtlas(font);
    // Only the low three bits are drawn. Each 9 has its rightmost bit set.
    expect(glyphFor(font, "A").blank).toBe(true);
    expect(atlas.glyphsById?.get(0x41)?.blank).toBe(true);
    expect(atlas.fallback.blank).toBe(true);
    expect(atlas.glyphs.get("B")?.blank).toBe(false);
    const layout = layoutText("A?B", atlas, { size: 5 });
    expect(layout.quads.map((q) => q.x0)).toEqual([8]);
    expect(layout.width).toBe(12);
  });

  it("matches the visible pixels for all five row widths and 32 bit patterns", () => {
    for (let width = 1; width <= 5; width++) {
      const font = createBitmapFont({
        ...tiny(),
        cellWidth: 6,
        glyphWidth: width,
        firstCodePoint: 0x1f600,
        glyphs: Array.from({ length: 32 }, (_, i) => i.toString(32)),
        fallback: "0",
      });
      const atlas = buildGlyphAtlas(font);
      for (const glyph of font.glyphs.values()) {
        const entry = atlas.glyphsById?.get(glyph.codePoint);
        expect(entry).toBe(atlas.glyphs.get(glyph.char));
        if (!entry) throw new Error("Missing astral glyph");
        let ink = false;
        for (let x = 0; x < font.cellWidth; x++) {
          const offset =
            (entry.y + entry.height - 1) * atlas.width + entry.x + x;
          const covered = atlas.data[4 * offset + 3] === 255;
          expect(covered).toBe(glyphPixel(font, glyph, x, 0));
          ink ||= covered;
        }
        expect(entry.blank).toBe(!ink);
      }
    }
  });

  it("marks an all-zero glyph blank whatever the face", () => {
    const font = createBitmapFont({ ...tiny(), glyphs: ["00000", "65656"] });
    expect(glyphFor(font, "A").blank).toBe(true);
    expect(glyphFor(font, "B").blank).toBe(false);
    expect(
      layoutText("AB", buildGlyphAtlas(font), { size: 5 }).quads,
    ).toHaveLength(1);
  });
});

describe("buildGlyphAtlas", () => {
  const atlas = buildGlyphAtlas();

  it("packs the built-in face into one power-of-two RGBA8 buffer", () => {
    expect(atlas.width).toBe(128);
    expect(atlas.height).toBe(128);
    expect(Math.log2(atlas.width) % 1).toBe(0);
    expect(Math.log2(atlas.height) % 1).toBe(0);
    // §77's tightly packed RGBA8 contract — the shape @fourjs/render's
    // TextureSource validates.
    expect(atlas.data).toBeInstanceOf(Uint8Array);
    expect(atlas.data.length).toBe(atlas.width * atlas.height * 4);
  });

  it("carries the font's metrics so a layout needs only the atlas", () => {
    expect(atlas.font).toBe(BUILTIN_FONT);
    expect(atlas.cellWidth).toBe(BUILTIN_FONT.cellWidth);
    expect(atlas.cellHeight).toBe(BUILTIN_FONT.cellHeight);
    expect(atlas.ascent).toBe(BUILTIN_FONT.ascent);
    expect(atlas.descent).toBe(BUILTIN_FONT.descent);
    expect(atlas.lineHeight).toBe(BUILTIN_FONT.lineHeight);
    expect(atlas.padding).toBe(1);
  });

  it("has an entry per covered character, plus the fallback", () => {
    expect(atlas.glyphs.size).toBe(BUILTIN_FONT.glyphs.size);
    for (const char of REQUIRED) {
      const entry = atlas.glyphs.get(char);
      expect(entry, `no atlas entry for ${char}`).toBeDefined();
      expect(entry?.advance).toBe(6);
      expect(entry?.width).toBe(6);
      expect(entry?.height).toBe(12);
    }
    expect(atlas.glyphs.get(" ")?.blank).toBe(true);
    expect(atlas.glyphs.get("A")?.blank).toBe(false);
    expect(atlas.fallback.char).toBe("");
    expect(atlas.glyphs.has("")).toBe(false);
  });

  it("packs every cell inside the atlas without overlapping another", () => {
    const claimed = new Uint8Array(atlas.width * atlas.height);
    const entries = [...atlas.glyphs.values(), atlas.fallback];
    expect(entries.length).toBe(96);

    for (const entry of entries) {
      expect(entry.x).toBeGreaterThanOrEqual(atlas.padding);
      expect(entry.y).toBeGreaterThanOrEqual(atlas.padding);
      expect(entry.x + entry.width).toBeLessThanOrEqual(atlas.width);
      expect(entry.y + entry.height).toBeLessThanOrEqual(atlas.height);

      for (let y = entry.y; y < entry.y + entry.height; y += 1) {
        for (let x = entry.x; x < entry.x + entry.width; x += 1) {
          const at = y * atlas.width + x;
          expect(
            claimed[at],
            `texel ${String(x)},${String(y)} is claimed twice`,
          ).toBe(0);
          claimed[at] = 1;
        }
      }
    }
    expect(claimed.reduce<number>((sum, flag) => sum + flag, 0)).toBe(
      96 * 6 * 12,
    );
  });

  it("leaves a transparent gutter between cells, with no ink outside one", () => {
    const claimed = new Uint8Array(atlas.width * atlas.height);
    for (const entry of [...atlas.glyphs.values(), atlas.fallback]) {
      for (let y = entry.y; y < entry.y + entry.height; y += 1) {
        for (let x = entry.x; x < entry.x + entry.width; x += 1) {
          claimed[y * atlas.width + x] = 1;
        }
      }
    }
    for (let y = 0; y < atlas.height; y += 1) {
      for (let x = 0; x < atlas.width; x += 1) {
        if (claimed[y * atlas.width + x] === 1) {
          continue;
        }
        expect(
          texel(atlas, x, y)[3],
          `ink outside a cell at ${String(x)},${String(y)}`,
        ).toBe(0);
      }
    }
  });

  it("writes white texels whose alpha alone carries coverage", () => {
    const entry = atlas.glyphs.get("H");
    expect(entry).toBeDefined();
    if (entry === undefined) {
      return;
    }
    // Cell row 1 is H's top row, and the Y flip puts it near the cell's top:
    // atlasY = y + cellHeight - 1 - cellRow.
    const inkY = entry.y + atlas.cellHeight - 1 - 1;
    expect(texel(atlas, entry.x, inkY)).toEqual([255, 255, 255, 255]);
    expect(texel(atlas, entry.x + 4, inkY)).toEqual([255, 255, 255, 255]);
    // …and the counters between the stems are clear — white, alpha 0, *not*
    // transparent black, so linear filtering never fades a glyph towards grey.
    expect(texel(atlas, entry.x + 1, inkY)).toEqual([255, 255, 255, 0]);
    // Cell row 0 (headroom) sits at the very top of the cell, and column 5 is
    // the inter-glyph gap.
    expect(texel(atlas, entry.x, entry.y + atlas.cellHeight - 1)).toEqual([
      255, 255, 255, 0,
    ]);
    expect(texel(atlas, entry.x + 5, inkY)).toEqual([255, 255, 255, 0]);
    // The gutter texel to the left of the cell.
    expect(texel(atlas, entry.x - 1, inkY)[3]).toBe(0);
  });

  it("writes rows bottom-up, so v0 is a glyph's bottom (§7a)", () => {
    const entry = atlas.glyphs.get("T");
    expect(entry).toBeDefined();
    if (entry === undefined) {
      return;
    }
    // T's crossbar is its top row (cell row 1) — high in the atlas.
    const barY = entry.y + atlas.cellHeight - 1 - 1;
    for (let x = 0; x < 5; x += 1) {
      expect(texel(atlas, entry.x + x, barY)[3]).toBe(255);
    }
    // T has no descender, so the two rows just above the cell's bottom edge —
    // cell rows 9 and 8 — are clear.
    expect(texel(atlas, entry.x + 2, entry.y + 2)[3]).toBe(0);
    expect(texel(atlas, entry.x + 2, entry.y + 3)[3]).toBe(0);
    // The stem is present just above them, on the baseline row (cell row 7).
    expect(texel(atlas, entry.x + 2, entry.y + 4)[3]).toBe(255);

    // v0 is the bottom edge and v1 the top, both normalized against height.
    expect(entry.v0).toBeLessThan(entry.v1);
    expect(entry.v0).toBeCloseTo(entry.y / atlas.height, 12);
    expect(entry.v1).toBeCloseTo(
      (entry.y + atlas.cellHeight) / atlas.height,
      12,
    );
    expect(entry.u0).toBeCloseTo(entry.x / atlas.width, 12);
    expect(entry.u1).toBeCloseTo((entry.x + atlas.cellWidth) / atlas.width, 12);
  });

  it("leaves a blank glyph's cell entirely transparent", () => {
    const entry = atlas.glyphs.get(" ");
    expect(entry).toBeDefined();
    if (entry === undefined) {
      return;
    }
    for (let y = entry.y; y < entry.y + entry.height; y += 1) {
      for (let x = entry.x; x < entry.x + entry.width; x += 1) {
        expect(texel(atlas, x, y)[3]).toBe(0);
      }
    }
  });

  it("packs tighter with padding 0, and still without overlap", () => {
    const tight = buildGlyphAtlas(BUILTIN_FONT, { padding: 0 });
    expect(tight.padding).toBe(0);
    expect(tight.width).toBe(64);
    expect(tight.height).toBe(128);
    expect(tight.data.length).toBe(tight.width * tight.height * 4);
    const claimed = new Set<number>();
    for (const entry of [...tight.glyphs.values(), tight.fallback]) {
      for (let y = entry.y; y < entry.y + entry.height; y += 1) {
        for (let x = entry.x; x < entry.x + entry.width; x += 1) {
          const at = y * tight.width + x;
          expect(claimed.has(at)).toBe(false);
          claimed.add(at);
        }
      }
    }
    expect(claimed.size).toBe(96 * 6 * 12);
  });

  it("rejects invalid padding (§85)", () => {
    expect(() => buildGlyphAtlas(BUILTIN_FONT, { padding: -1 })).toThrow(
      RangeError,
    );
    expect(() => buildGlyphAtlas(BUILTIN_FONT, { padding: 1.5 })).toThrow(
      RangeError,
    );
    expect(() =>
      buildGlyphAtlas(BUILTIN_FONT, { padding: Number.NaN }),
    ).toThrow(RangeError);
  });

  it("is deterministic: same font in, byte-identical buffer out (§33)", () => {
    const first = buildGlyphAtlas();
    const second = buildGlyphAtlas();
    expect(first.width).toBe(second.width);
    expect(first.height).toBe(second.height);
    expect(first.data).not.toBe(second.data);
    // TypedArray equality — avoid Array.from on the full atlas (CI timeout under load).
    expect(first.data).toEqual(second.data);
    expect([...first.glyphs.keys()]).toEqual([...second.glyphs.keys()]);
    for (const [char, entry] of first.glyphs) {
      expect(second.glyphs.get(char)).toEqual(entry);
    }
  });
});

describe("layoutText", () => {
  const atlas = buildGlyphAtlas();
  // size = lineHeight makes one font pixel one world unit: advance 6, ascent 8,
  // descent 4, so every expectation below is readable by eye.
  const unit = { size: atlas.lineHeight };

  it("returns nothing for the empty string", () => {
    const layout = layoutText("", atlas, unit);
    expect(layout.quads).toEqual([]);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
    expect(layout.lineCount).toBe(0);
  });

  it("accumulates advances across a line", () => {
    const layout = layoutText("ABC", atlas, unit);
    expect(layout.quads).toHaveLength(3);
    expect(layout.quads.map((quad) => quad.x0)).toEqual([0, 6, 12]);
    expect(layout.quads.map((quad) => quad.x1)).toEqual([6, 12, 18]);
    expect(layout.width).toBe(18);
    expect(layout.height).toBe(12);
    expect(layout.lineCount).toBe(1);
  });

  it("puts the origin on the first baseline, +Y up (§7a)", () => {
    const [quad] = layoutText("A", atlas, unit).quads;
    expect(quad).toBeDefined();
    expect(quad?.x0).toBe(0);
    expect(quad?.y0).toBe(-4); // descent below the baseline
    expect(quad?.y1).toBe(8); // ascent above it
    expect((quad?.y1 ?? 0) - (quad?.y0 ?? 0)).toBe(atlas.cellHeight);
  });

  it("scales metrics by size / lineHeight, not by an em", () => {
    const layout = layoutText("AB", atlas, { size: 0.5 });
    const scale = 0.5 / atlas.lineHeight;
    expect(layout.quads[0]?.y1).toBeCloseTo(atlas.ascent * scale, 12);
    expect(layout.quads[0]?.y0).toBeCloseTo(-atlas.descent * scale, 12);
    expect(layout.quads[1]?.x0).toBeCloseTo(6 * scale, 12);
    expect(layout.width).toBeCloseTo(12 * scale, 12);
    expect(layout.height).toBe(0.5);
  });

  it("copies each glyph's atlas rectangle onto its quad", () => {
    const [quad] = layoutText("g", atlas, unit).quads;
    const entry = atlas.glyphs.get("g");
    expect(entry).toBeDefined();
    expect(quad?.u0).toBe(entry?.u0);
    expect(quad?.v0).toBe(entry?.v0);
    expect(quad?.u1).toBe(entry?.u1);
    expect(quad?.v1).toBe(entry?.v1);
  });

  it("advances through a space without emitting a quad", () => {
    const layout = layoutText("A B", atlas, unit);
    expect(layout.quads).toHaveLength(2);
    expect(layout.quads[1]?.x0).toBe(12);
    expect(layout.width).toBe(18);
  });

  it("starts a new line on \\n, one line of leading down", () => {
    const layout = layoutText("ABC\nD", atlas, unit);
    expect(layout.lineCount).toBe(2);
    expect(layout.height).toBe(24);
    expect(layout.width).toBe(18); // the widest line, not the last
    expect(layout.quads).toHaveLength(4);
    const last = layout.quads[3];
    expect(last?.x0).toBe(0); // pen returned to the left edge
    expect(last?.y0).toBe(-16); // baseline at -size, minus the descent
    expect(last?.y1).toBe(-4);
  });

  it("counts a trailing newline as an empty final line", () => {
    const layout = layoutText("A\n", atlas, unit);
    expect(layout.lineCount).toBe(2);
    expect(layout.height).toBe(24);
    expect(layout.quads).toHaveLength(1);
  });

  it("inserts letterSpacing between glyphs and never around a line", () => {
    const layout = layoutText("ABC", atlas, { size: 12, letterSpacing: 2 });
    expect(layout.quads.map((quad) => quad.x0)).toEqual([0, 8, 16]);
    // Two gaps for three glyphs — no trailing spacing, so width stays exact.
    expect(layout.width).toBe(22);
  });

  it("applies letterSpacing per line, not across the break", () => {
    const layout = layoutText("AB\nCD", atlas, { size: 12, letterSpacing: 3 });
    expect(layout.quads.map((quad) => quad.x0)).toEqual([0, 9, 0, 9]);
    expect(layout.width).toBe(15);
  });

  it("tightens on negative letterSpacing", () => {
    const layout = layoutText("AB", atlas, { size: 12, letterSpacing: -1 });
    expect(layout.quads[1]?.x0).toBe(5);
    expect(layout.width).toBe(11);
  });

  it("draws the fallback box for anything the font does not cover", () => {
    const layout = layoutText("é", atlas, unit);
    expect(layout.quads).toHaveLength(1);
    expect(layout.quads[0]?.u0).toBe(atlas.fallback.u0);
    expect(layout.quads[0]?.v0).toBe(atlas.fallback.v0);
    expect(layout.width).toBe(6);
  });

  it("treats an astral character as one glyph, not two surrogates", () => {
    const layout = layoutText("😀", atlas, unit);
    expect(layout.quads).toHaveLength(1);
    expect(layout.width).toBe(6);
    expect(layout.quads[0]?.u0).toBe(atlas.fallback.u0);
  });

  it("skips \\r so CRLF text lays out like LF text", () => {
    const crlf = layoutText("AB\r\nCD", atlas, unit);
    const lf = layoutText("AB\nCD", atlas, unit);
    expect(JSON.stringify(crlf)).toBe(JSON.stringify(lf));
  });

  it("draws a tab and other control characters as the fallback box", () => {
    const layout = layoutText("\t", atlas, unit);
    expect(layout.quads).toHaveLength(1);
    expect(layout.quads[0]?.u0).toBe(atlas.fallback.u0);
  });

  it("rejects a non-positive or non-finite size (§85)", () => {
    expect(() => layoutText("A", atlas, { size: 0 })).toThrow(RangeError);
    expect(() => layoutText("A", atlas, { size: -1 })).toThrow(RangeError);
    expect(() => layoutText("A", atlas, { size: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() =>
      layoutText("A", atlas, { size: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
  });

  it("rejects a non-finite letterSpacing (§85)", () => {
    expect(() =>
      layoutText("A", atlas, { size: 12, letterSpacing: Number.NaN }),
    ).toThrow(RangeError);
  });

  it("validates before short-circuiting on the empty string", () => {
    expect(() => layoutText("", atlas, { size: -1 })).toThrow(RangeError);
  });

  it("freezes its result, quads included", () => {
    const layout = layoutText("A", atlas, unit);
    expect(Object.isFrozen(layout)).toBe(true);
    expect(Object.isFrozen(layout.quads)).toBe(true);
    expect(Object.isFrozen(layout.quads[0])).toBe(true);
  });

  it("aligns nothing by default, and leaves the widest line alone (§56, R-28)", () => {
    // `"left"` is a distinct code path, not merely the identity offset: the
    // shift loop never runs, which is what makes an unaligned layout the
    // pre-R-28 numbers bit for bit.
    const plain = layoutText("ABC\nA", atlas, unit);
    const left = layoutText("ABC\nA", atlas, { ...unit, align: "left" });
    expect(JSON.stringify(left)).toBe(JSON.stringify(plain));
    expect(left.quads.map((quad) => quad.x0)).toEqual([0, 6, 12, 0]);
  });

  it("centres each short line within the widest line's extent (§56)", () => {
    const layout = layoutText("ABC\nA", atlas, { ...unit, align: "center" });

    // The long line is untouched — its offset is exactly zero.
    expect(layout.quads.slice(0, 3).map((quad) => quad.x0)).toEqual([0, 6, 12]);
    // The short line is inset by (18 - 6) / 2.
    expect(layout.quads[3]?.x0).toBe(6);
    expect(layout.quads[3]?.x1).toBe(12);
    // The block's own extent and origin do not move with the alignment.
    expect(layout.width).toBe(18);
    expect(layout.lineCount).toBe(2);
  });

  it("right-aligns by the full difference (§56)", () => {
    const layout = layoutText("ABC\nA", atlas, { ...unit, align: "right" });

    expect(layout.quads.slice(0, 3).map((quad) => quad.x0)).toEqual([0, 6, 12]);
    expect(layout.quads[3]?.x0).toBe(12);
    expect(layout.quads[3]?.x1).toBe(18);
  });

  it("aligns every line of a three-line block, blanks and all", () => {
    // The middle line is a lone space: it emits no quad, so the line's quad
    // range is empty and the shift must simply find nothing to move.
    const layout = layoutText("ABCD\n \nAB", atlas, {
      ...unit,
      align: "center",
    });

    expect(layout.lineCount).toBe(3);
    expect(layout.width).toBe(24);
    expect(layout.quads).toHaveLength(6);
    expect(layout.quads.map((quad) => quad.x0)).toEqual([0, 6, 12, 18, 6, 12]);
  });

  it("aligns a single line to nothing at all", () => {
    // One line *is* the widest line, so every alignment agrees with `"left"`.
    const plain = JSON.stringify(layoutText("ABC", atlas, unit));
    for (const align of ["center", "right"] as const) {
      expect(JSON.stringify(layoutText("ABC", atlas, { ...unit, align }))).toBe(
        plain,
      );
    }
  });

  it("freezes aligned quads too", () => {
    const layout = layoutText("ABC\nA", atlas, { ...unit, align: "right" });
    expect(Object.isFrozen(layout.quads[3])).toBe(true);
  });

  it("is deterministic: same input, identical numbers (§33)", () => {
    const text = "Motor 42 C\n(nominal): 98.6%";
    const first = layoutText(text, atlas, { size: 0.25, letterSpacing: 0.01 });
    const second = layoutText(text, atlas, { size: 0.25, letterSpacing: 0.01 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    // …and against a second atlas built independently from the same face.
    const third = layoutText(text, buildGlyphAtlas(), {
      size: 0.25,
      letterSpacing: 0.01,
    });
    expect(JSON.stringify(third)).toBe(JSON.stringify(first));
  });
});

describe("native typeface outlines", () => {
  const source = {
    resolution: 10,
    ascender: 8,
    underlineThickness: 1,
    boundingBox: { yMin: -2, yMax: 9 },
    glyphs: {
      O: { ha: 12, o: "m 0 0 l 10 0 l 10 10 l 0 10 m 2 2 l 2 8 l 8 8 l 8 2" },
      "?": { ha: 7, o: "m 1 0 q 4 4 2 6 b 6 0 4 3 6 2 l 1 0" },
      " ": { ha: 3 },
    },
  };
  const font = new TypefaceFont(source);
  it("preserves holes, winding and pen advances in flat and solid geometry", () => {
    for (const depth of [0, 2]) {
      const mesh = font.geometry("O O", { depth });
      let area = 0;
      const indices = mesh.indices!,
        positions = mesh.positions;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]].map(
          (i) => 3 * i,
        );
        if ([a, b, c].every((i) => positions[i + 2] === depth / 2))
          area +=
            ((positions[b] - positions[a]) *
              (positions[c + 1] - positions[a + 1]) -
              (positions[b + 1] - positions[a + 1]) *
                (positions[c] - positions[a])) /
            2;
      }
      expect(area).toBeCloseTo(1.28, 5);
      expect(Math.max(...positions.filter((_, i) => i % 3 === 0))).toBe(2.5);
      mesh.dispose();
    }
    const empty = font.geometry(" \n ");
    expect(empty.vertexCount).toBe(0);
    empty.dispose();
    const single = font.geometry("O");
    expect(single.vertexCount).toBeGreaterThan(0);
    single.dispose();
  });
  it("handles endpoint-first commands, fallback Unicode, reversal and newlines", () => {
    const paths = font.paths("O\r\n🌀", { size: 10 });
    expect(paths).toHaveLength(2);
    expect(paths[1].commands[1]).toEqual({
      kind: "quadratic",
      x: 4,
      y: -8,
      controlX: 2,
      controlY: -6,
    });
    expect(paths[1].commands[2]).toEqual({
      kind: "cubic",
      x: 6,
      y: -12,
      control1X: 4,
      control1Y: -9,
      control2X: 6,
      control2Y: -10,
    });
    expect(
      font.paths("O?", { size: 10, direction: "rtl" })[1].commands[0],
    ).toEqual({ kind: "move", x: 7, y: 0 });
    expect(
      font.paths("O?", { size: 10, direction: "tb" })[1].commands[0],
    ).toEqual({ kind: "move", x: 0, y: 8 });
  });
  it("rejects invalid metrics, truncated outlines and undefined glyphs", () => {
    for (const data of [
      null,
      { ...source, resolution: 0 },
      { ...source, ascender: NaN },
      { ...source, boundingBox: [] },
      ...["k 0 0", "l 1 1", "m 1", "m 0 nan", 3].map((o) => ({
        ...source,
        glyphs: { a: { ha: 1, o } },
      })),
    ])
      expect(() => new TypefaceFont(data)).toThrow();
    expect(() =>
      new TypefaceFont({ ...source, glyphs: {} }).paths("X"),
    ).toThrow();
    expect(() => font.paths("O", { size: 0 })).toThrow();
    expect(() => font.geometry("O", { depth: -1 })).toThrow();
    expect(() => font.geometry("O", { tolerance: 0 })).toThrow();
  });
});

describe("typeface glyphs with overlapping contours", () => {
  it("extrudes two overlapping squares as one shell, with no internal wall", () => {
    const font = new TypefaceFont({
      resolution: 10,
      ascender: 8,
      underlineThickness: 1,
      boundingBox: { yMin: -2, yMax: 9 },
      glyphs: {
        A: {
          ha: 40,
          o: "m 0 0 l 20 0 l 20 20 l 0 20 m 10 10 l 30 10 l 30 30 l 10 30",
        },
      },
    });
    const mesh = font.geometry("A", { depth: 10, bevelEnabled: false });
    const { positions, normals, indices } = mesh;
    if (normals === undefined || indices === undefined) {
      throw new Error("extruded glyph is missing normals or indices");
    }
    let internal = 0;
    const covers = (x: number, y: number): boolean => {
      // Size 1 over resolution 10 scales the font units by 0.1: [0,2]² ∪ [1,3]².
      const inFirst = x > 0 && x < 2 && y > 0 && y < 2;
      const inSecond = x > 1 && x < 3 && y > 1 && y < 3;
      return inFirst || inSecond;
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i];
      const b = indices[i + 1];
      const c = indices[i + 2];
      const nz =
        Math.abs(normals[a * 3 + 2]) +
        Math.abs(normals[b * 3 + 2]) +
        Math.abs(normals[c * 3 + 2]);
      if (nz > 1e-6) continue;
      const mx = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
      const my =
        (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) /
        3;
      const nx = normals[a * 3];
      const ny = normals[a * 3 + 1];
      if (
        covers(mx + nx * 0.05, my + ny * 0.05) &&
        covers(mx - nx * 0.05, my - ny * 0.05)
      ) {
        internal += 1;
      }
    }
    expect(internal).toBe(0);
    mesh.dispose();
  });
});
