import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readTableDirectory } from "../src/sfnt/directory.js";
import { readGdefClasses } from "../src/sfnt/gdef.js";

function words(...values: number[]) {
  const view = new DataView(new ArrayBuffer(2 * values.length));
  values.forEach((value, index) => view.setUint16(index * 2, value));
  return view;
}

function parse(...values: number[]) {
  return readGdefClasses(
    new Map([
      ["GDEF", words(...values)],
      ["maxp", words(1, 0, 8)],
    ]),
  );
}

it("reads base, ligature and mark classes for glyphs in the shaping references", () => {
  for (const [font, base, ligature, mark] of [
    ["NotoSans", 36, 1654, 2663],
    ["NotoSansArabic", 1085, 705, 609],
  ] as const) {
    const bytes = readFileSync(
      new URL(
        `../../../tests/fixtures/fonts/${font}-Regular.ttf`,
        import.meta.url,
      ),
    );
    const classes = readGdefClasses(readTableDirectory(bytes));
    expect(classes?.glyphClass(base)).toBe(1);
    expect(classes?.glyphClass(ligature)).toBe(2);
    expect(classes?.glyphClass(mark)).toBe(3);
    expect(classes?.markAttachmentClass(mark)).toBe(0);
  }
});

it("reads dense classes and inclusive, disjoint attachment ranges independently", () => {
  const classes = parse(
    1,
    3,
    18,
    0,
    0,
    30,
    0,
    0,
    0,
    1,
    2,
    3,
    3,
    4,
    3,
    2,
    2,
    2,
    2,
    7,
    4,
    7,
    255,
  );
  const glyphs = [0, 1, 2, 3, 4, 5, 6, 7];
  expect(glyphs.map((g) => classes?.glyphClass(g))).toEqual([
    0, 0, 3, 4, 3, 0, 0, 0,
  ]);
  expect(glyphs.map((g) => classes?.markAttachmentClass(g))).toEqual([
    0, 0, 7, 0, 255, 255, 255, 255,
  ]);
});

it("distinguishes a missing table from absent optional class definitions", () => {
  expect(readGdefClasses(new Map())).toBeUndefined();
  const classes = parse(1, 0, 0, 0, 0, 0);
  expect(classes?.glyphClass(0)).toBe(0);
  expect(classes?.markAttachmentClass(0)).toBe(0);
});

it("rejects malformed headers, offsets and class values", () => {
  expect(() => readGdefClasses(new Map([["GDEF", words()]]))).toThrow(/maxp/);
  expect(() => parse(1, 1, 0, 0, 0, 0)).toThrow(/header/);
  expect(() => parse(1, 3, 0, 0, 0, 0)).toThrow(/header/);
  expect(() => parse(1, 0, 4, 0, 0, 0)).toThrow(/overlaps/);
  expect(() => parse(1, 0, 65535, 0, 0, 0)).toThrow(RangeError);
  expect(() => parse(1, 0, 12, 0, 0, 0, 3)).toThrow(/format/);
  expect(() => parse(1, 0, 12, 0, 0, 0, 1, 7, 2, 1, 1)).toThrow(/glyph count/);
  expect(() => parse(1, 0, 12, 0, 0, 0, 1, 7, 1, 5)).toThrow(/class value/);
  expect(() => parse(1, 0, 0, 0, 0, 12, 2, 1, 0, 7, 256)).toThrow(
    /class value/,
  );
});

it("refuses reversed, out-of-bounds, overlapping and truncated ranges", () => {
  const ranges = (...values: number[]) =>
    parse(1, 0, 12, 0, 0, 0, 2, ...values);
  expect(() => ranges(1, 4, 3, 1)).toThrow(/range/);
  expect(() => ranges(1, 0, 8, 1)).toThrow(/range/);
  expect(() => ranges(65535, 0, 7, 1, 0, 7, 1)).toThrow(/range/);
  expect(() => ranges(1, 0, 7)).toThrow(RangeError);
});
