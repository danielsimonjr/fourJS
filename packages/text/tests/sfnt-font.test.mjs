import { describe, expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { parseOpenTypeTypeface } from "../src/opentype.js";
import { readSfntFont } from "../src/sfnt/font.js";
import {
  cff2Font,
  cffFont,
  cmapFormat0,
  cmapFormat4,
  cmapGroups,
  cmapTable,
  compositeGlyph,
  cs,
  longs,
  simpleGlyph,
  trueTypeFont,
  words,
} from "./sfnt-builder.mjs";
import { fixtureFont, hashed, snapshot } from "./sfnt-snapshot.mjs";

// Values read by opentype.js 2.0.2 from the same bytes. sfnt-snapshot.mjs has
// the callbacks that record them.
const reference = recorded(import.meta.url);

/** Compares everything the reader returns with the recording of `name`. */
function expectRecorded(name, bytes) {
  expect(snapshot(bytes)).toEqual(reference(name));
}

const SQUARE = simpleGlyph([
  [0, 0, true],
  [0, 100, true],
  [100, 100, true],
  [100, 0, true],
]);
const outlineOf = (bytes, glyph) => readSfntFont(bytes).outline(glyph);
const charactersOf = (cmap, glyphCount = 20) =>
  Object.fromEntries(
    readSfntFont(trueTypeFont({ glyphs: Array(glyphCount).fill([]), cmap }))
      .characters,
  );

describe("real fonts", () => {
  it.each([
    "NotoSans-Regular.ttf",
    "NotoSansArabic-Regular.ttf",
    "noto-geometry.ttf",
    "cubic-test.otf",
    "noto-sans-cff.otf",
    "noto-sans-jp-cid.otf",
  ])("reads every glyph of %s like opentype.js", (name) => {
    const bytes = fixtureFont(name);
    expect(hashed(snapshot(bytes))).toEqual(reference(name));
  });
});

describe("cmap", () => {
  const read = (name, cmap, options) =>
    expectRecorded(
      name,
      trueTypeFont({ glyphs: Array(20).fill(SQUARE), cmap, ...options }),
    );

  it("reads format 4 with deltas, glyph lists and overlapping segments", () => {
    read(
      "cmap format 4",
      cmapTable([
        3,
        1,
        cmapFormat4([
          [32, 34, -31],
          [65, 70, 0, [5, 0, 6, 7, 8, 9]],
          // The first segment that holds a code maps it.
          [68, 72, -60],
          // The delta applies to listed glyphs and wraps at 65536.
          [100, 101, -2, [12, 13]],
          [0xe000, 0xe001, 0x200a],
        ]),
      ]),
    );
  });

  it("exposes the same format 4 mappings through random access and iteration", () => {
    const cmap = cmapTable([
      3,
      1,
      cmapFormat4([
        [65, 68, -65],
        [126, 130, -2, [6, 0, 7, 0, 8]],
        // Overlapping ranges retain the first segment's mapping.
        [130, 132, 1, [1, 6, 100]],
        [0x400, 0x402, -0x3f8],
      ]),
    ]);
    const { characters } = readSfntFont(
      trueTypeFont({ glyphs: Array(10).fill([]), cmap }),
    );
    const expected = new Map([
      [66, 1],
      [67, 2],
      [68, 3],
      [126, 4],
      [128, 5],
      [130, 6],
      [131, 7],
      [0x400, 8],
      [0x401, 9],
    ]);
    expect(characters.size).toBe(expected.size);
    expect([...characters.entries()]).toEqual([...expected]);
    expect([...characters.keys()]).toEqual([...expected.keys()]);
    expect([...characters.values()]).toEqual([...expected.values()]);
    const visited = [];
    characters.forEach(function (glyph, key, owner) {
      expect(owner).toBe(characters);
      this.push([key, glyph]);
    }, visited);
    expect(visited).toEqual([...expected]);
    expect(characters.size).toBe(visited.length);
    for (const key of [
      ...expected.keys(),
      -1,
      65,
      66.5,
      127,
      129,
      132,
      133,
      0x402,
      0xffff,
      NaN,
    ]) {
      expect(characters.get(key)).toBe(expected.get(key));
      expect(characters.has(key)).toBe(expected.has(key));
    }
  });

  it("validates truncated format 4 segments and glyph arrays when opening the font", () => {
    const table = cmapFormat4([[200, 201, 0, [3, 4]]]);
    expect(() => charactersOf(cmapTable([3, 1, table.slice(0, -6)]))).toThrow(
      /Truncated cmap format 4 subtable/,
    );
    expect(() => charactersOf(cmapTable([3, 1, table.slice(0, -2)]))).toThrow(
      /Truncated cmap format 4 glyph array/,
    );
  });

  it("decodes Macintosh format 4 deltas and lists in Roman code order", () => {
    expect(
      charactersOf(
        cmapTable([
          1,
          0,
          cmapFormat4([
            [65, 66, -64],
            [0x80, 0x82, 1, [2, 3, 0]],
          ]),
        ]),
      ),
    ).toEqual({ 65: 1, 66: 2, 0xc4: 3, 0xc5: 4 });
  });

  it("reads formats 12 and 13 beyond the Basic Multilingual Plane", () => {
    read(
      "cmap format 12",
      cmapTable(
        [3, 1, cmapFormat4([[65, 66, -64]])],
        [
          3,
          10,
          cmapGroups(12, [
            [65, 67, 3],
            [0x1f600, 0x1f603, 10],
          ]),
        ],
      ),
    );
    read(
      "cmap format 13",
      cmapTable([
        0,
        4,
        cmapGroups(13, [
          [65, 70, 3],
          [0x10fffe, 0x10ffff, 4],
        ]),
      ]),
    );
  });

  it("prefers the last Unicode subtable and keeps symbol codes", () => {
    const unicode = cmapFormat4([[65, 66, -64]]);
    read(
      "cmap symbol",
      cmapTable(
        [0, 3, unicode],
        [3, 0, cmapFormat4([[0xf041, 0xf042, 0xfc2]])],
      ),
    );
    read(
      "cmap unicode order",
      cmapTable([0, 3, unicode], [3, 1, cmapFormat4([[65, 66, -60]])]),
    );
    // Encoding 5 holds variation sequences.
    read("cmap variation sequences", [
      ...cmapTable([0, 3, unicode], [0, 5, [...words(14), ...longs(10, 0)]]),
    ]);
  });

  it("reads format 0 with Unicode codes, which opentype.js refuses", () => {
    expect(
      charactersOf(cmapTable([3, 1, cmapFormat0({ 65: 2, 233: 3 })])),
    ).toEqual({ 65: 2, 233: 3 });
  });

  it("turns Macintosh Roman codes into Unicode", () => {
    // 0x8e is é, 0xdb is € and 0xf0 is the Apple logo.
    const glyphs = { 65: 2, 0x8e: 3, 0xdb: 4, 0xf0: 5 };
    expect(charactersOf(cmapTable([1, 0, cmapFormat0(glyphs)]))).toEqual({
      65: 2,
      0xe9: 3,
      0x20ac: 4,
      0xf8ff: 5,
    });
    // The order stays ascending: 0x80 is Ä and 0x81 is Å, but 0xca is U+00A0.
    const font = readSfntFont(
      trueTypeFont({
        glyphs: Array(20).fill([]),
        cmap: cmapTable([1, 0, cmapFormat0({ 0x80: 2, 0x81: 3, 0xca: 4 })]),
      }),
    );
    expect([...font.characters.keys()]).toEqual([0xa0, 0xc4, 0xc5]);
  });

  it("uses the character set of the Macintosh language", () => {
    const croatian = 18 + 1;
    expect(
      charactersOf(cmapTable([1, 0, cmapFormat0({ 0xa9: 3 }, croatian)])),
    ).toEqual({ 0x160: 3 });
    expect(charactersOf(cmapTable([1, 0, cmapFormat0({ 0xa9: 3 })]))).toEqual({
      0xa9: 3,
    });
  });

  it("uses Macintosh Roman only without a Unicode subtable", () => {
    expect(
      charactersOf(
        cmapTable(
          [0, 3, cmapFormat4([[0x416, 0x417, -0x415]])],
          [1, 0, cmapFormat0({ 65: 9 })],
        ),
      ),
    ).toEqual({ 0x416: 1, 0x417: 2 });
  });

  it("treats glyph 0 and glyphs the font lacks as missing characters", () => {
    expect(
      charactersOf(cmapTable([3, 1, cmapFormat4([[65, 90, -65]])]), 4),
    ).toEqual({ 66: 1, 67: 2, 68: 3 });
  });

  it("reads a last segment that is not the end marker", () => {
    expect(
      charactersOf(
        cmapTable([3, 1, cmapFormat4([[65, 66, -64]], { terminate: false })]),
      ),
    ).toEqual({ 65: 1, 66: 2 });
  });

  it.each([
    ["format 2", [3, 1, words(2, 6, 0)], /format 2 is not supported/],
    ["format 6", [3, 1, words(6, 12, 0, 65, 1, 1)], /format 6/],
    ["format 14 alone", [0, 5, words(14, 0, 10, 0, 0)], /no Unicode/],
    ["a Japanese encoding", [3, 2, words(2, 6, 0)], /no Unicode/],
    [
      "codes beyond Unicode",
      [3, 10, cmapGroups(12, [[0x10ffff, 0x110000, 1]])],
      /beyond Unicode/,
    ],
  ])("refuses %s", (_, record, message) => {
    expect(() => charactersOf(cmapTable(record))).toThrow(message);
  });
});

describe("glyf", () => {
  it("starts contours and implies on-curve points like opentype.js", () => {
    const on = (x, y) => [x, y, true];
    const off = (x, y) => [x, y, false];
    expectRecorded(
      "simple glyphs",
      trueTypeFont({
        glyphs: [
          SQUARE,
          // The last point is on the curve.
          simpleGlyph([off(0, 0), off(51, 100), on(100, 0)]),
          // Only the first point is.
          simpleGlyph([on(0, 0), off(51, 100), off(101, 7)]),
          // None is, so the contour starts between two control points.
          simpleGlyph([off(0, 0), off(0, 101), off(101, 100), off(103, 0)]),
          // One and two points, and several contours.
          simpleGlyph([on(5, 6)], [off(7, 9)], [on(0, 0), on(9, -9)]),
          [],
        ],
      }),
    );
  });

  it("reads short, repeated and unchanged coordinates", () => {
    // Points (10, 0), (20, 0), (30, 0), (30, 40), (30, 20): four points share
    // one flag through a repeat count.
    const glyph = [
      ...words(1, 0, 0, 0, 0, 4, 2),
      ...[0xde, 0xad], // Two instruction bytes.
      ...[0x01 | 0x02 | 0x10 | 0x20 | 0x08, 2], // Short positive x, same y.
      ...[0x01 | 0x10 | 0x04 | 0x20], // Same x, short positive y.
      ...[0x01 | 0x10 | 0x04], // Same x, short negative y.
      ...[10, 10, 10],
      ...[40, 20],
    ];
    const bytes = trueTypeFont({ glyphs: [[], glyph] });
    expectRecorded("compact glyph", bytes);
    expect(outlineOf(bytes, 1)).toContainEqual({ type: "L", x: 30, y: 40 });
  });

  const WORDS = 1;
  const OFFSETS = 2;
  const half = 0x2000;

  it("places components by offset, scale and matrix", () => {
    expectRecorded(
      "composite glyphs",
      trueTypeFont({
        glyphs: [
          [],
          SQUARE,
          simpleGlyph([
            [0, 0, false],
            [33, 101, false],
            [99, 3, true],
          ]),
          compositeGlyph(
            [OFFSETS, 1, [10, 246]],
            [OFFSETS | WORDS, 2, words(300, -400)],
          ),
          compositeGlyph([OFFSETS | 8, 2, [1, 2, ...words(half)]]),
          compositeGlyph([OFFSETS | 0x40, 2, [1, 2, ...words(half, -half)]]),
          compositeGlyph([
            OFFSETS | 0x80,
            2,
            [1, 2, ...words(half, 0x1234, -0x0765, half + 1)],
          ]),
          // A composite of composites, with instructions at the end.
          compositeGlyph(
            [OFFSETS, 4, [7, 7]],
            [OFFSETS | 8 | 0x100, 6, [0, 0, ...words(0x6000, 1), 0]],
          ),
          compositeGlyph([OFFSETS, 0, [0, 0]]),
        ],
      }),
    );
  });

  it("aligns components by point numbers", () => {
    expectRecorded(
      "matched points",
      trueTypeFont({
        glyphs: [
          [],
          SQUARE,
          compositeGlyph([OFFSETS, 1, [0, 0]], [0, 1, [2, 0]]),
          compositeGlyph(
            [OFFSETS, 1, [5, 5]],
            [WORDS | 8, 1, words(3, 2, half)],
          ),
        ],
      }),
    );
  });

  it("scales the offset of a component that asks for it", () => {
    const font = (flags) =>
      trueTypeFont({
        glyphs: [
          [],
          SQUARE,
          compositeGlyph([OFFSETS | 8 | flags, 1, [100, 60, ...words(half)]]),
        ],
      });
    expect(outlineOf(font(0x1000), 2)[1]).toEqual({ type: "L", x: 100, y: 60 });
    expect(outlineOf(font(0x800), 2)[1]).toEqual({ type: "L", x: 50, y: 30 });
  });

  it.each([
    ["a composite of itself", [compositeGlyph([OFFSETS, 1, [0, 0]])], /itself/],
    [
      "composites of each other",
      [
        compositeGlyph([OFFSETS, 2, [0, 0]]),
        compositeGlyph([OFFSETS, 1, [0, 0]]),
      ],
      /itself/,
    ],
    [
      "a missing component",
      [compositeGlyph([OFFSETS, 99, [0, 0]])],
      /does not exist/,
    ],
    [
      "a missing or phantom point",
      [compositeGlyph([OFFSETS, 2, [0, 0]], [0, 2, [4, 0]]), SQUARE],
      /points that its outlines lack/,
    ],
    [
      "contours out of order",
      [words(2, 0, 0, 0, 0, 3, 2, 0)],
      /contours are out of order/,
    ],
    [
      "flags past the last point",
      [[...words(1, 0, 0, 0, 0, 1, 0), 9, 200]],
      /repeat past the last point/,
    ],
    [
      "cubic control points",
      [[...words(1, 0, 0, 0, 0, 0, 0), 0x80, 0, 0, 0, 0]],
      /Cubic/,
    ],
    ["a record that is cut short", [words(1, 0, 0)], /outside/i],
  ])("refuses %s", (_, glyphs, message) => {
    const bytes = trueTypeFont({ glyphs: [[], ...glyphs] });
    expect(() => outlineOf(bytes, 1)).toThrow(message);
    // Glyphs are decoded on request, so the damage stays in that glyph.
    expect(outlineOf(bytes, 0)).toEqual([]);
  });

  it("refuses composites nested deeper than the limit", () => {
    const glyphs = [SQUARE];
    for (let depth = 0; depth < 120; depth += 1) {
      glyphs.push(compositeGlyph([OFFSETS | WORDS, depth, words(1, 0)]));
    }
    const bytes = trueTypeFont({ glyphs });
    expect(outlineOf(bytes, 99)[0]).toEqual({ type: "M", x: 199, y: 0 });
    expect(() => outlineOf(bytes, 120)).toThrow(/nested too deeply/);
  });
});

/** A charstring that draws a closed box, so a following glyph can be compared. */
const BOX = cs(10, 20, "rmoveto", 50, 60, -50, "hlineto", "endchar");

describe("CFF", () => {
  it("draws every path operator", () => {
    const start = [100, 100, "rmoveto"];
    const glyph = (...items) => cs(...start, ...items, "endchar");
    const wave = [10, 20, 30, 40, 50, -60];
    expectRecorded(
      "path operators",
      cffFont({
        charstrings: [
          cs("endchar"),
          glyph(10, 20, -30, 40, "rlineto"),
          glyph(10, 20, 30, "hlineto"),
          glyph(10, 20, 30, 40, "vlineto"),
          glyph(...wave, ...wave, "rrcurveto"),
          glyph(...wave, 7, 8, "rcurveline"),
          glyph(7, 8, 9, -10, ...wave, "rlinecurve"),
          glyph(5, 1, 2, 3, 4, 10, 20, 30, 40, "vvcurveto"),
          glyph(1, 2, 3, 4, "vvcurveto"),
          glyph(5, 1, 2, 3, 4, 10, 20, 30, 40, "hhcurveto"),
          glyph(1, 2, 3, 4, 5, 6, 7, 8, 9, "hvcurveto"),
          glyph(1, 2, 3, 4, 5, "vhcurveto", 9, 8, 7, 6, "hvcurveto"),
          glyph(1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, "vhcurveto"),
          cs(
            10,
            "hmoveto",
            5,
            "hlineto",
            20,
            "vmoveto",
            5,
            "vlineto",
            "endchar",
          ),
          glyph(1, 2, 3, 4, 5, 6, 7, "hflex"),
          glyph(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 50, "flex"),
          glyph(1, 2, 3, 4, 5, 6, 7, 8, 9, "hflex1"),
          glyph(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, "flex1"),
          glyph(11, 2, 13, 4, 15, 6, 17, 8, 19, 10, 11, "flex1"),
          // Every number format, with fractions.
          glyph(1000, -1000, "rlineto", 0.5, -0.25, "rlineto", 5000, "hlineto"),
          // Flexes with fractions end exactly at the start height.
          glyph(0.1, 1.7, "rlineto", 1, 2, 0.3, 4, 5, 6, 7, "hflex"),
        ],
      }),
    );
  });

  it("skips widths, hints and masks", () => {
    const mask = [0xa5, 0x80];
    expectRecorded(
      "hints and widths",
      cffFont({
        advances: [500, 501, 502, 503, 504, 505, 506, 507],
        charstrings: [
          cs(77, "endchar"),
          cs(77, 10, 20, "rmoveto", 5, "hlineto", "endchar"),
          cs(77, 10, "hmoveto", 5, "vlineto", "endchar"),
          cs(77, 10, "vmoveto", 5, "vlineto", "endchar"),
          cs(
            77,
            1,
            2,
            "hstem",
            3,
            4,
            "vstem",
            10,
            "hmoveto",
            5,
            "hlineto",
            "endchar",
          ),
          // Nine stems need two mask bytes. The last two are implied.
          cs(
            ...[77, 1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, "hstemhm"],
            ...[1, 2, 3, 4, "hintmask", mask, "cntrmask", mask],
            ...[10, 20, "rmoveto", 5, "hlineto", "hintmask", mask, "endchar"],
          ),
          cs(
            1,
            2,
            "vstemhm",
            "dotsection",
            9,
            "hmoveto",
            5,
            "hlineto",
            "endchar",
          ),
          cs(10, 20, "rmoveto", 30, 40, "rmoveto", 5, "hlineto", "endchar"),
        ],
      }),
    );
  });

  it("calls local and global subroutines with each bias", () => {
    const line = (length) => cs(length, "hlineto", "return");
    const font = (count) => {
      const bias = count < 1240 ? 107 : 1131;
      const subrs = Array.from({ length: count }, () => cs("return"));
      subrs[0] = line(5);
      subrs[count - 1] = cs(1 - bias, "callgsubr", "return");
      const globalSubrs = subrs.slice();
      globalSubrs[1] = line(9);
      // An `endchar` in a subroutine ends the glyph.
      globalSubrs[2] = cs(3, "vlineto", "endchar");
      return cffFont({
        subrs,
        globalSubrs,
        charstrings: [
          BOX,
          cs(
            ...[1, "hmoveto", -bias, "callsubr", count - 1 - bias, "callsubr"],
            ...[2 - bias, "callgsubr"],
          ),
        ],
      });
    };
    expectRecorded("few subroutines", font(4));
    expectRecorded("many subroutines", font(1240));
  });

  it("reads CID-keyed fonts with their own subroutines per font DICT", () => {
    const dicts = [
      { subrs: [cs(5, "hlineto", "return")] },
      { subrs: [cs(9, "vlineto", "return")] },
    ];
    const glyph = cs(1, "hmoveto", -107, "callsubr", "endchar");
    const charstrings = [glyph, glyph, glyph];
    expectRecorded(
      "FDSelect format 0",
      cffFont({ charstrings, cid: { dicts, select: [0, 0, 1, 0] } }),
    );
    expectRecorded(
      "FDSelect format 3",
      cffFont({
        charstrings,
        cid: {
          dicts,
          select: [3, ...words(2, 0), 1, ...words(2), 0, ...words(3)],
        },
      }),
    );
  });

  // `endchar` with four operands: the accent offset, the base and the accent.
  const accented = cs(200, 0, "rmoveto", 7, -5, 65, 193, "endchar");
  const accentParts = [
    cs("endchar"),
    cs(10, "hmoveto", 50, 60, "hlineto", "endchar"),
    cs(0, 700, "rmoveto", 1, 2, 3, 4, 5, 6, "rrcurveto", "endchar"),
    accented,
  ];

  it("builds accented characters from the Standard Encoding", () => {
    // A is string 34 and grave is string 124.
    for (const [name, charset] of [
      ["charset format 0", [0, ...words(34, 124, 400)]],
      ["charset format 1", [1, ...words(34), 0, ...words(124), 1]],
      ["charset format 2", [2, ...words(34, 0, 124, 1)]],
    ]) {
      expectRecorded(name, cffFont({ charset, charstrings: accentParts }));
    }
    const isoAdobe = Array.from({ length: 125 }, () => cs("endchar"));
    isoAdobe[34] = accentParts[1];
    isoAdobe[124] = accentParts[2];
    isoAdobe[1] = accented;
    expectRecorded("ISOAdobe charset", cffFont({ charstrings: isoAdobe }));
  });

  it("closes a contour that lacks endchar", () => {
    const outline = outlineOf(
      cffFont({ charstrings: [cs(1, "hmoveto", 5, "hlineto")] }),
      0,
    );
    expect(outline.at(-1)).toEqual({ type: "Z" });
  });

  it("starts a contour at the current point when a font draws first", () => {
    expect(
      outlineOf(cffFont({ charstrings: [cs(5, 6, "hlineto", "endchar")] }), 0),
    ).toEqual([
      { type: "M", x: 0, y: 0 },
      { type: "L", x: 5, y: 0 },
      { type: "L", x: 5, y: 6 },
      { type: "Z" },
    ]);
  });

  describe("font matrix", () => {
    const matrix = (...values) => [[0x0c07, ...values]];
    const box = (options) =>
      outlineOf(cffFont({ charstrings: [BOX], ...options }), 0);

    it("leaves the scale to head", () => {
      const plain = box({});
      expect(box({ top: matrix("0.001", 0, 0, "0.001", 0, 0) })).toEqual(plain);
      expect(
        box({ unitsPerEm: 64, top: matrix("1E-3", 0, 0, ".001", 0, 0) }),
      ).toEqual(plain);
    });

    it("applies a slant", () => {
      const [move] = box({ top: matrix("0.001", 0, "0.0005", "0.001", 0, 0) });
      expect(move).toEqual({ type: "M", x: 20, y: 20 });
    });

    it("combines the matrices of a CID-keyed font", () => {
      const cid = (entries) => ({
        dicts: [{ entries }, {}],
        select: [0, 0],
      });
      const slant = matrix(1, 0, "0.5", 1, 0, 0);
      const top = matrix("0.001", 0, 0, "0.001", 0, 0);
      expect(box({ top, cid: cid(slant) })[0]).toEqual({
        type: "M",
        x: 20,
        y: 20,
      });
      expect(() =>
        box({ top, cid: cid(matrix("0.5", 0, 0, "0.5", 0, 0)) }),
      ).toThrow(/different scales/);
    });
  });

  it.each([
    ["Type 1 charstrings", { top: [[0x0c06, 1]] }, /Type 2/],
    ["stroked glyphs", { top: [[0x0c05, 2]] }, /strokes/],
    ["a flat matrix", { top: [[0x0c07, 1, 0, 0, 0, 0, 0]] }, /matrix/],
    ["a broken number", { top: [[0x0c07, "1.?"]] }, /invalid number/],
  ])("refuses %s", (_, options, message) => {
    expect(() =>
      readSfntFont(cffFont({ charstrings: [BOX], ...options })),
    ).toThrow(message);
  });

  it.each([
    ["an unknown operator", cs(1, 2, [2]), /operator 2 is not supported/],
    ["arithmetic", cs(1, 2, [12, 10]), /12 10 is not supported/],
    ["missing operands", cs(1, "rmoveto"), /lacks operands/],
    ["a call without a number", cs("callsubr"), /lacks an operand/],
    ["a missing subroutine", cs(50, "callsubr"), /no item 157/],
    ["a fractional subroutine", cs(0.5, "callsubr"), /no item/],
    ["endless recursion", cs(-107, "callgsubr"), /nested too deeply/],
    ["odd line operands", cs(1, 2, 3, "rlineto"), /cannot take 3/],
    ["odd curve operands", cs(1, 2, 3, 4, 5, "rrcurveto"), /cannot take 5/],
    ["a mask that is cut short", cs(1, 2, "hintmask"), /cut short/],
    ["too many operands", cs(...Array(514).fill(1)), /too many operands/],
    ["CFF2 operators", cs(1, "blend"), /not allowed in CFF1/],
    ["an unknown accent", cs(0, 0, 65, 0, "endchar"), /standard code/],
    ["an accent of itself", cs(0, 0, 32, 32, "endchar"), /part of another/],
  ])("refuses a charstring with %s", (_, charstring, message) => {
    const bytes = cffFont({
      charstrings: [cs("endchar"), charstring],
      subrs: [cs("return")],
      globalSubrs: [cs(-107, "callgsubr")],
    });
    expect(() => outlineOf(bytes, 1)).toThrow(message);
    expect(outlineOf(bytes, 0)).toEqual([]);
  });

  it("refuses accents in a CID-keyed font", () => {
    const bytes = cffFont({
      charstrings: [cs(0, 0, 65, 193, "endchar")],
      cid: { dicts: [{}], select: [0, 0] },
    });
    expect(() => outlineOf(bytes, 0)).toThrow(/standard code 65/);
  });
});

describe("CFF2", () => {
  const M = (x, y) => ({ type: "M", x, y });
  const L = (x, y) => ({ type: "L", x, y });

  it("draws the default instance and closes each contour", () => {
    const bytes = cff2Font({
      regionCounts: [1, 2],
      dicts: [
        { subrs: [cs(5, 100, 1, "blend", "hlineto")] },
        { variationIndex: 1, subrs: [cs(9, 1, 2, 1, "blend", "vlineto")] },
      ],
      // Format 4 has 32-bit glyphs and 16-bit font DICTs.
      select: [
        4,
        ...longs(2, 0),
        ...words(0),
        ...longs(1),
        ...words(1),
        ...longs(3),
      ],
      charstrings: [
        // Two values with one change each.
        cs(10, 20, 100, 200, 2, "blend", "rmoveto", -107, "callsubr"),
        cs(10, "hmoveto", -107, "callsubr", 8, "vmoveto", 3, "hlineto"),
        // `vsindex` selects the data with one region.
        cs(0, "vsindex", 10, 100, 1, "blend", "hmoveto", 3, "hlineto"),
      ],
    });
    const font = readSfntFont(bytes);
    expect(font.outline(0)).toEqual([M(10, 20), L(15, 20), { type: "Z" }]);
    expect(font.outline(1)).toEqual([
      M(10, 0),
      L(10, 9),
      { type: "Z" },
      M(10, 17),
      L(13, 17),
      { type: "Z" },
    ]);
    expect(font.outline(2)).toEqual([M(10, 0), L(13, 0), { type: "Z" }]);
  });

  it("matches opentype.js apart from the last close", () => {
    const bytes = cff2Font({
      charstrings: [
        [],
        cs(10, 20, 100, 200, 2, "blend", "rmoveto", 5, 6, "hlineto"),
      ],
    });
    const expected = reference("CFF2 glyph");
    expected.outlines[1].push({ type: "Z" });
    expect(snapshot(bytes)).toEqual(expected);
  });

  it.each([
    ["endchar", cs("endchar"), /not allowed in CFF2/],
    ["a blend without its changes", cs(1, 1, "blend"), /invalid operands/],
    ["unknown variation data", cs(9, "vsindex", 1, 1, "blend"), /data 9/],
  ])("refuses %s", (_, charstring, message) => {
    expect(() => outlineOf(cff2Font({ charstrings: [charstring] }), 0)).toThrow(
      message,
    );
  });
});

describe("tables", () => {
  const glyphs = [SQUARE, SQUARE, SQUARE];

  it("repeats the last advance and reads short glyph offsets", () => {
    expectRecorded(
      "short tables",
      trueTypeFont({ glyphs, advances: [100, 200] }),
    );
  });

  it("needs neither name nor post", () => {
    const font = readSfntFont(
      trueTypeFont({ glyphs, tables: { name: undefined, post: undefined } }),
    );
    expect(font.underlineThickness).toBe(0);
    expect(font.outline(1)).toHaveLength(6);
  });

  it.each([
    ["glyph offsets that are too short", { loca: longs(0, 0) }, /loca/],
    ["metrics that are too short", { hmtx: words(1) }, /hmtx/],
    ["no outlines", { glyf: undefined }, /no TrueType or CFF outlines/],
  ])("refuses %s", (_, tables, message) => {
    expect(() => readSfntFont(trueTypeFont({ glyphs, tables }))).toThrow(
      message,
    );
  });
});

describe("compact format 13 character maps", () => {
  const fontFor = (groups) =>
    trueTypeFont({
      glyphs: [[], SQUARE, []],
      cmap: cmapTable([3, 10, cmapGroups(13, groups)]),
    });

  it("keeps all Unicode code points in one range and resolves supplementary characters", () => {
    const bytes = fontFor([[0, 0x10ffff, 1]]);
    const { characters } = readSfntFont(bytes);
    const face = parseOpenTypeTypeface(bytes);
    bytes.fill(0);
    expect([...characters.ranges()]).toEqual([[0, 0x10ffff, 1]]);
    expect(characters.size).toBe(0x110000);
    expect(characters.get(0)).toBe(1);
    expect(characters.get(0x10ffff)).toBe(1);
    expect(characters.has(0x110000)).toBe(false);
    expect(characters.has(1.5)).toBe(false);
    expect(face.paths("A😀\u{10ffff}")).toHaveLength(3);
  });

  it("preserves gaps, fallback, map order and glyph filtering", () => {
    const bytes = fontFor([
      [63, 63, 1],
      [64, 64, 0],
      [65, 66, 2],
      [71, 80, 3],
      [100, 99, 1],
      [0x10000, 0x10000, 1],
    ]);
    const { characters } = readSfntFont(bytes);
    expect([...characters.keys()]).toEqual([63, 65, 66, 0x10000]);
    expect([...characters.values()]).toEqual([1, 2, 2, 1]);
    expect(characters.get(63)).toBe(1);
    expect(characters.get(66)).toBe(2);
    expect(characters.get(67)).toBeUndefined();
    const calls = [];
    characters.forEach(function (value, key, source) {
      expect(source).toBe(characters);
      this.push([key, value]);
    }, calls);
    expect(calls).toEqual([...characters]);
    // A and B have no contour. Missing characters use the outline for '?'.
    expect(parseOpenTypeTypeface(bytes).paths("AB@Z")).toHaveLength(2);
    expect(() =>
      parseOpenTypeTypeface(fontFor([[65, 66, 1]])).paths("Z"),
    ).toThrow(/Missing typeface glyph/);
  });

  it("retains the last valid mapping for unsorted overlapping groups", () => {
    const bytes = fontFor([
      [65, 70, 1],
      [63, 66, 2],
      [65, 65, 1],
      [65, 70, 0],
    ]);
    const { characters } = readSfntFont(bytes);
    expect(characters.size).toBe(8);
    expect([...characters]).toEqual([
      [63, 2],
      [64, 2],
      [65, 1],
      [66, 2],
      [67, 1],
      [68, 1],
      [69, 1],
      [70, 1],
    ]);
    expect(characters.get(65)).toBe(1);
    expect(characters.has(71)).toBe(false);
    expect(parseOpenTypeTypeface(bytes).paths("ABC")).toHaveLength(2);
  });
});
