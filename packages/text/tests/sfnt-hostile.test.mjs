/** Font bytes are untrusted input (§96): damage must be refused quickly. */
import { describe, expect, it } from "vitest";
import { isFourError } from "@fourjs/core";
import { readSfntFont } from "../src/sfnt/font.js";
import {
  createOpenTypeMsdfAtlas,
  openTypeGlyphOutline,
  parseOpenTypeTypeface,
} from "../src/opentype.js";
import {
  cff2Font,
  cffFont,
  cmapGroups,
  cmapTable,
  compositeGlyph,
  cs,
  longs,
  simpleGlyph,
  trueTypeFont,
  words,
} from "./sfnt-builder.mjs";
import { fixtureFont } from "./sfnt-snapshot.mjs";

/** Reads the whole font. Returns `true` when it was refused with the documented error. */
function isRefused(bytes) {
  try {
    parseOpenTypeTypeface(bytes);
    return false;
  } catch (error) {
    if (!isFourError(error) || error.code !== "UNTRUSTED_INPUT_REJECTED") {
      throw error;
    }
    return true;
  }
}

/** Every record of the table directory. */
function directory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: view.getUint16(4) }, (_, index) => ({
    lengthAt: 12 + index * 16 + 12,
    offset: view.getUint32(12 + index * 16 + 8),
    length: view.getUint32(12 + index * 16 + 12),
  }));
}

const cid = {
  dicts: [
    { subrs: [cs(5, "hlineto", "return")] },
    { subrs: [cs(9, "vlineto", "return")] },
  ],
  select: [3, ...words(2, 0), 1, ...words(2), 0, ...words(3)],
};
const calling = cs(1, 2, "rmoveto", -107, "callsubr", 7, "vlineto", "endchar");
const square = simpleGlyph([
  [0, 0, true],
  [0, 9, false],
  [9, 9, true],
]);

const fonts = [
  ["a TrueType font", fixtureFont("noto-geometry.ttf")],
  ["a CFF font", fixtureFont("noto-sans-cff.otf")],
  ["a CID-keyed font", fixtureFont("noto-sans-jp-cid.otf")],
  ["cubic-test.otf", fixtureFont("cubic-test.otf")],
  [
    "a small CID-keyed font",
    cffFont({ charstrings: [calling, calling, calling], cid }),
  ],
  [
    "a CFF2 font",
    cff2Font({
      select: cid.select,
      dicts: cid.dicts.map(({ subrs }) => ({
        subrs: subrs.map((subr) => subr.slice(0, -1)),
      })),
      charstrings: Array(3).fill(
        cs(1, 2, 30, 40, 2, "blend", "rmoveto", -107, "callsubr"),
      ),
    }),
  ],
  [
    "a composite font",
    trueTypeFont({
      glyphs: [
        square,
        square,
        compositeGlyph([2, 1, [5, 5]], [0, 1, [2, 0]]),
        compositeGlyph([2, 2, [0, 0]], [10, 1, [0, 0, 0x20, 0]]),
      ],
      cmap: cmapTable([
        3,
        10,
        cmapGroups(12, [
          [65, 67, 1],
          [0x1f600, 0x1f601, 2],
        ]),
      ]),
    }),
  ],
];

describe.each(fonts)("%s", (_, font) => {
  it("reads without damage", () => {
    expect(isRefused(font)).toBe(false);
  });

  it("is read or refused after a cut at any length", () => {
    const step = Math.max(1, Math.floor(font.length / 700));
    for (let length = 0; length < font.length; length += step) {
      isRefused(font.subarray(0, length));
    }
    expect(isRefused(font.subarray(0, font.length >> 1))).toBe(true);
  });

  it("is read or refused after each table is cut", () => {
    for (const { lengthAt, length } of directory(font)) {
      const step = Math.max(1, Math.floor(length / 300));
      for (let kept = 0; kept < length; kept += step) {
        const cut = font.slice();
        new DataView(cut.buffer).setUint32(lengthAt, kept);
        isRefused(cut);
      }
    }
  });

  it("is read or refused after a changed byte", () => {
    const changed = font.slice();
    const step = Math.max(1, Math.floor(font.length / 1500));
    for (let at = 0; at < font.length; at += step) {
      const original = changed[at];
      for (const value of [original ^ (1 << (at % 8)), 0, 0x7f, 0xff]) {
        changed[at] = value;
        isRefused(changed);
      }
      changed[at] = original;
    }
  }, 180_000);
});

describe("small files that ask for much work", () => {
  /** A glyph with 60,000 points in about 500 bytes, all at the origin. */
  const dense = [
    ...words(1, 0, 0, 0, 0, 59_999, 0),
    ...Array.from({ length: 234 }, () => [0x39, 255]).flat(),
    ...[0x39, 95],
  ];
  const manyLetters = (glyphCount) =>
    cmapTable([
      3,
      10,
      cmapGroups(12, [[0x10000, 0x10000 + glyphCount - 2, 1]]),
    ]);

  it("decodes a dense glyph", () => {
    const bytes = trueTypeFont({ glyphs: [[], dense] });
    expect(openTypeGlyphOutline(bytes, "A").commands).toHaveLength(60_002);
  });

  it.each([
    // Off-curve points become curves, which flatten into many pieces.
    ["segment", dense.map((byte) => (byte === 0x39 ? 0x38 : byte))],
    ["step", dense],
  ])(
    "refuses an atlas past the %s limit",
    (limit, glyph) => {
      const bytes = trueTypeFont({ glyphs: [[], glyph] });
      const build = () =>
        createOpenTypeMsdfAtlas(bytes, { characters: "A", pixelsPerEm: 1024 });
      expect(build).toThrow(new RegExp(`${limit} limit`));
    },
    180_000,
  );

  it.each([
    [16, 19, 240],
    [32, 19, 800],
    [64, 36, 2944],
    [128, 70, 11264],
  ])(
    "charges the exact cubic field work at %i texels per em",
    (pixelsPerEm, segments, cellTexels) => {
      const bytes = fixtureFont("cubic-test.otf");
      const build = (maximumFieldWork) =>
        createOpenTypeMsdfAtlas(bytes, {
          characters: "C",
          pixelsPerEm,
          maximumFieldWork,
        });
      const work = segments * cellTexels;
      expect(() => build(work - 1)).toThrow(
        `needs ${segments} segments × ${cellTexels} texels per cell`,
      );
      expect(build(work).glyphs.has("C")).toBe(true);
    },
  );

  it("keeps a default-density Arabic atlas above the upload budget", () => {
    // The 512-character row of benchmarks/text-atlas.md. The work charge
    // is independent of the distance tests skipped by the rasterizer.
    const bytes = fixtureFont("NotoSansArabic-Regular.ttf");
    const codes = [...readSfntFont(bytes).characters.keys()]
      .filter((c) => c >= 32 && (c < 127 || c >= 160))
      .sort((a, b) => a - b);
    const characters = String.fromCodePoint(...codes.slice(0, 512));
    expect(() =>
      createOpenTypeMsdfAtlas(bytes, {
        characters,
        maximumFieldWork: 2 ** 28,
      }),
    ).toThrow("315319 segments × 1428 texels per cell");
    expect(createOpenTypeMsdfAtlas(bytes, { characters }).glyphs.size).toBe(
      512,
    );
  }, 30_000);

  it("refuses an atlas past a step limit the application lowered", () => {
    const bytes = trueTypeFont({ glyphs: [[], dense] });
    const build = (maximumFieldWork) =>
      createOpenTypeMsdfAtlas(bytes, { characters: "A", maximumFieldWork });
    expect(() => build(2 ** 20)).toThrow(/1048576 step limit/);
    for (const invalid of [0, -1, Number.NaN]) {
      expect(() => build(invalid)).toThrow(/maximumFieldWork must be positive/);
    }
    // The default and an explicit default are the same atlas.
    expect(build(2 ** 34).data).toEqual(build(undefined).data);
  }, 180_000);

  it("maps many code points to one dense glyph", () => {
    const bytes = trueTypeFont({
      glyphs: [[], dense],
      cmap: cmapTable([3, 10, cmapGroups(13, [[0, 0x3ffff, 1]])]),
    });
    expect(isRefused(bytes)).toBe(false);
  }, 180_000);

  it("refuses many glyphs that share one dense record", () => {
    const glyphCount = 2000;
    const bytes = trueTypeFont({
      glyphs: Array(glyphCount).fill([]),
      cmap: manyLetters(glyphCount),
      tables: {
        glyf: dense,
        // Offsets may not go back, so the record alternates with empty slots.
        loca: Array.from({ length: glyphCount + 1 }, (_, glyph) =>
          longs(glyph % 2 ? 0 : dense.length),
        ).flat(),
      },
    });
    expect(isRefused(bytes)).toBe(true);
  }, 180_000);

  it("refuses many composites of one dense glyph", () => {
    const glyphs = [[], dense];
    while (glyphs.length < 2000) glyphs.push(compositeGlyph([2, 1, [0, 0]]));
    const bytes = trueTypeFont({ glyphs, cmap: manyLetters(2000) });
    expect(isRefused(bytes)).toBe(true);
  }, 180_000);

  it("refuses composites that double at each level", () => {
    const glyphs = [[], []];
    for (let depth = 1; depth < 90; depth += 1) {
      glyphs.push(compositeGlyph([2, depth, [0, 0]], [2, depth, [0, 0]]));
    }
    // The outline is empty, and each level is assembled once.
    const empty = trueTypeFont({ glyphs, cmap: manyLetters(glyphs.length) });
    expect(isRefused(empty)).toBe(false);
    glyphs[1] = square;
    const full = trueTypeFont({ glyphs, cmap: manyLetters(glyphs.length) });
    expect(isRefused(full)).toBe(true);
  }, 180_000);

  it("refuses subroutines that multiply at each level", () => {
    const calls = (index) =>
      cs(
        ...Array(50)
          .fill([index - 107, "callsubr"])
          .flat(),
        "return",
      );
    const subrs = Array.from({ length: 9 }, (_, index) => calls(index + 1));
    subrs.push(cs(1, "hlineto", "return"));
    const bytes = cffFont({
      subrs,
      charstrings: [cs("endchar"), cs(-107, "callsubr", "endchar")],
    });
    expect(isRefused(bytes)).toBe(true);
  }, 180_000);

  it("refuses font DICTs that share one long private DICT", () => {
    // Each of the 2000 dictionaries reads the same 60,000 bytes.
    const bytes = cff2Font({
      charstrings: [[]],
      dicts: Array.from({ length: 2000 }, () => ({})),
      sharedPrivateBytes: 60_000,
    });
    expect(isRefused(bytes)).toBe(true);
  }, 180_000);

  it.each([
    ["groups", longs(0xffffffff)],
    ["repeated groups", longs(4, ...Array(4).fill([0, 0x10ffff, 1]).flat())],
  ])(
    "refuses a cmap with too many %s",
    (_, groups) => {
      const cmap = cmapTable([
        3,
        10,
        [...words(12, 0), ...longs(0, 0), ...groups],
      ]);
      const bytes = trueTypeFont({ glyphs: [[], square], cmap });
      expect(isRefused(bytes)).toBe(true);
    },
    180_000,
  );
});
