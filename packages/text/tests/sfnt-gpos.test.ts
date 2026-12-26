import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readTableDirectory } from "../src/sfnt/directory.js";
import { readGdefClasses } from "../src/sfnt/gdef.js";
import { applyGpos } from "../src/sfnt/gpos.js";
import {
  readLayout,
  type LayoutGlyph,
  type LayoutLookup,
} from "../src/sfnt/layout.js";
import { WorkBudget } from "../src/sfnt/work-budget.js";

function words(...values: number[]) {
  const table = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((value, i) => table.setUint16(i * 2, value));
  return table;
}
const glyph = (id: number, advance = 0): LayoutGlyph => ({
  id,
  advance,
  x: 0,
  y: 0,
  cluster: 0,
});
const lookup = (type: number, ...subtables: DataView[]): LayoutLookup => ({
  type,
  subtables,
  flags: 0,
  features: [],
});
function apply(glyphs: LayoutGlyph[], ...lookups: LayoutLookup[]) {
  applyGpos(glyphs, lookups, undefined, new WorkBudget(0), false);
  return glyphs.map((g) => [g.advance, g.x, g.y]);
}

function noto(arabic: boolean, glyphs: LayoutGlyph[]) {
  const name = arabic ? "NotoSansArabic" : "NotoSans";
  const bytes = readFileSync(
    new URL(
      `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
      import.meta.url,
    ),
  );
  const tables = readTableDirectory(bytes);
  const budget = new WorkBudget(bytes.length);
  const lookups = readLayout(
    tables.get("GPOS")!,
    arabic ? "arab" : "latn",
    new Set(["kern", "mark", "mkmk"]),
    budget,
    9,
  );
  applyGpos(glyphs, lookups, readGdefClasses(tables), budget, arabic);
  return glyphs.map((g) => [g.advance, g.x, g.y]);
}

it("matches Noto Sans AV kerning and acute placement in design units", () => {
  expect(noto(false, [glyph(36, 639), glyph(57, 600)])).toEqual([
    [599, 0, 0],
    [600, 0, 0],
  ]);
  expect(noto(false, [glyph(91, 529), glyph(2663)])).toEqual([
    [529, 0, 0],
    [0, 6, 0],
  ]);
  expect(noto(false, [glyph(36, 639), glyph(2663), glyph(57, 600)])[0][0]).toBe(
    599,
  );
});

it("positions Arabic marks in logical order against right-to-left pen origins", () => {
  expect(
    noto(true, [
      glyph(102, 269),
      glyph(609),
      glyph(1085, 850),
      glyph(1228),
      glyph(771, 562),
      glyph(609),
    ]),
  ).toEqual([
    [269, 0, 0],
    [0, -35, -191],
    [850, 0, 0],
    [0, 301, -126],
    [562, 0, 0],
    [0, 139, 0],
  ]);
  // Trailing kasra uses the final component of the lam-alef ligature.
  expect(noto(true, [glyph(705, 599), glyph(609)])[1]).toEqual([0, 82, 0]);
});

it("reads packed single adjustments with placement, advance and device fields", () => {
  const a = words(1, 16, 0x1f, 3, -2, 5, 4, 0, 1, 1, 7);
  const b = words(2, 12, 4, 2, 12, -1, 1, 2, 3, 7);
  expect(apply([glyph(7, 200), glyph(3)], lookup(1, a), lookup(1, b))).toEqual([
    [204, 3, -2],
    [12, 0, 0],
  ]);
});

it("searches sorted pairs and consumes both glyphs only with a second value record", () => {
  const pair = words(1, 26, 4, 1, 1, 12, 2, 1, 5, -6, 2, 7, 8, 1, 1, 2);
  const miss = words(1, 18, 4, 0, 1, 12, 1, 4, 1, 1, 1, 2);
  expect(apply([glyph(2), glyph(2), glyph(2)], lookup(2, miss, pair))).toEqual([
    [7, 0, 0],
    [0, 8, 0],
    [0, 0, 0],
  ]);
  expect(apply([glyph(2), glyph(1)], lookup(2, pair))).toEqual([
    [5, 0, 0],
    [0, -6, 0],
  ]);
  expect(apply([glyph(2), glyph(8)], lookup(2, pair))).toEqual([
    [0, 0, 0],
    [0, 0, 0],
  ]);
});

it("uses class zero for absent second glyphs and overlaps adjacent pairs", () => {
  const table = words(
    2,
    24,
    4,
    0,
    30,
    38,
    2,
    2,
    0,
    0,
    1,
    -4,
    1,
    1,
    7,
    1,
    7,
    1,
    1,
    1,
    7,
    1,
    1,
  );
  expect(apply([glyph(7), glyph(7), glyph(1)], lookup(2, table))).toEqual([
    [-4, 0, 0],
    [1, 0, 0],
    [0, 0, 0],
  ]);
});

// Mark coverage, parent coverage, one MarkRecord and one base anchor.
function attachment(mark: number, parent: number) {
  return words(
    1,
    12,
    18,
    1,
    24,
    36,
    1,
    1,
    mark,
    1,
    1,
    parent,
    1,
    0,
    6,
    1,
    1,
    2,
    1,
    4,
    3,
    10,
    20,
    0,
    0,
  );
}

it("propagates chained mark anchors after later changes to the base", () => {
  const base = attachment(2, 1);
  const next = attachment(3, 2);
  const shift = words(1, 12, 7, 5, 7, -10, 1, 1, 1);
  expect(
    apply(
      [glyph(1, 100), glyph(2), glyph(3)],
      lookup(4, base),
      lookup(6, next),
      lookup(1, shift),
    ),
  ).toEqual([
    [90, 5, 7],
    [0, -76, 25],
    [0, -67, 43],
  ]);
  const absent = attachment(2, 1);
  absent.setUint16(38, 0);
  expect(
    apply([glyph(2), glyph(1), glyph(2), glyph(2)], lookup(4, absent, base)),
  ).toEqual([
    [0, 0, 0],
    [0, 0, 0],
    [0, 9, 18],
    [0, 9, 18],
  ]);
});

it("rejects truncated records, unsupported formats and mismatched coverage counts", () => {
  const check = (type: number, table: DataView) =>
    apply([glyph(1), glyph(2)], lookup(type, table));
  for (const [type, table, reason] of [
    [1, words(1, 0, 4), /offset/],
    [1, words(1, 6, 256, 1, 1, 1), /value format/],
    [1, words(2, 8, 4, 0, 1, 1, 1), /coverage/],
    [1, words(3, 6, 0, 1, 1, 1), /single format/],
    [2, words(1, 10, 0, 0, 0, 1, 1, 1), /coverage/],
    [2, words(1, 12, 4, 0, 1, 18, 1, 1, 1, 5), /Truncated/],
    [2, words(2, 16, 4, 0, 22, 22, 1, 1, 1, 1, 1, 1, 1, 1, 1), /pair class/],
    [2, words(3, 8, 0, 0, 1, 1, 1), /pair format/],
  ] as const)
    expect(() => check(type, table)).toThrow(reason);
  for (const [offset, value, reason] of [
    [0, 2, /mark format/],
    [24, 0, /coverage/],
    [26, 1, /mark record/],
    [28, 0, /mark record/],
    [40, 4, /anchor/],
  ] as const) {
    const table = attachment(2, 1);
    table.setUint16(offset, value);
    expect(() => check(4, table)).toThrow(reason);
  }
  const empty = attachment(2, 1);
  empty.setUint16(40, 0);
  expect(() => check(5, empty)).toThrow(/Empty/);
});

it("charges repeated backwards mark scans to the shared work budget", () => {
  const budget = new WorkBudget(0);
  budget.spend((1 << 20) - 12);
  expect(() =>
    applyGpos(
      [glyph(1), glyph(2), glyph(2), glyph(2)],
      [lookup(4, attachment(2, 1))],
      undefined,
      budget,
      false,
    ),
  ).toThrow(/work/);
});

it("anchors an intervening Arabic kasra to the first lam-alef component", () => {
  const mark = { ...glyph(609), ligatureComponent: 0 };
  expect(noto(true, [glyph(705, 599), mark])[1]).toEqual([0, 374, 0]);
});

it("skips marks outside a filtering set and separates ligature components", () => {
  const gdef = {
    glyphClass: () => 3,
    markAttachmentClass: () => 0,
    inMarkSet: (_index: number, id: number) => id !== 2,
  };
  const marks = [
    glyph(1),
    glyph(2),
    glyph(3),
    { ...glyph(4), ligatureComponent: 1 },
  ];
  const filtered = { ...lookup(6, attachment(3, 1)), flags: 16 };
  applyGpos(
    marks,
    [filtered, lookup(6, attachment(4, 3))],
    gdef,
    new WorkBudget(0),
    false,
  );
  expect(marks[2]).toMatchObject({ x: 9, y: 18 });
  expect(marks[3]).toMatchObject({ x: 0, y: 0 });
});
