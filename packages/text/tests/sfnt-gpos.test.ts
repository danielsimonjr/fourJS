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

const classes = {
  glyphClass: (id: number) => (id === 9 ? 3 : 1),
  markAttachmentClass: () => 0,
  inMarkSet: () => false,
};

it("resolves a contextual GPOS action through the font's actual LookupList, skipping marks", () => {
  // DFLT/kern selects only lookup 0. Its second input, after IgnoreMarks,
  // is positioned by lookup 1, an extension-wrapped SinglePos.
  const table = words(
    1,
    0,
    10,
    30,
    44,
    ...[1, 0x4446, 0x4c54, 8, 4, 0, 0, 0xffff, 1, 0], // ScriptList
    ...[1, 0x6b65, 0x726e, 8, 0, 1, 0], // FeatureList
    ...[2, 6, 40], // LookupList
    ...[7, 8, 1, 8, 3, 2, 1, 14, 20, 1, 1, 1, 1, 1, 1, 1, 2], // ContextPos
    ...[9, 0, 1, 8, 1, 1, 0, 8, 1, 8, 4, -25, 1, 1, 2], // ExtensionPos
  );
  const position = () => {
    const budget = new WorkBudget(table.byteLength);
    const selected = readLayout(table, "latn", new Set(["kern"]), budget, 9);
    const glyphs = [
      glyph(2, 80),
      glyph(1, 90),
      glyph(9),
      glyph(2, 80),
      glyph(2, 80),
    ];
    applyGpos(glyphs, selected, classes, budget, false);
    return glyphs.map((g) => g.advance);
  };
  expect(position()).toEqual([80, 90, 0, 55, 80]);
  table.setUint16(70, 2);
  expect(position).toThrow(/lookup index/i);
});

function context(target = 0, index = 0) {
  return lookup(7, words(3, 1, 1, 12, target, index, 1, 1, 2));
}

it("accepts both glyph and class sequence rules and ignores unknown top-level lookup types", () => {
  for (const rule of [
    words(1, 8, 1, 14, 1, 1, 2, 1, 4, 1, 1, 0, 0),
    words(2, 10, 16, 1, 24, 1, 1, 2, 1, 2, 1, 0, 1, 4, 1, 1, 0, 0),
  ]) {
    const selected = lookup(7, rule);
    selected.resolve = () => lookup(1, words(1, 8, 4, -5, 1, 1, 2));
    expect(apply([glyph(2, 80)], lookup(10), selected)).toEqual([[75, 0, 0]]);
  }
});

it("runs nested chained actions only inside their backtrack and lookahead, in record order", () => {
  // [1] 2 [3]. Nested child 0 is itself contextual. Child 1 adjusts a pair.
  const chain = lookup(
    8,
    words(3, 1, 24, 1, 30, 1, 36, 2, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 1, 1, 3),
  );
  const child = context();
  child.resolve = () => lookup(1, words(1, 8, 4, 12, 1, 1, 2));
  const pair = lookup(2, words(1, 18, 4, 0, 1, 12, 1, 3, -5, 1, 1, 2));
  const order: number[] = [];
  chain.resolve = (index) => {
    order.push(index);
    return index === 0 ? child : pair;
  };
  const glyphs = [2, 3, 1, 2, 3, 1, 2, 4].map((id) => glyph(id, 100));
  expect(apply(glyphs, chain).map(([advance]) => advance)).toEqual([
    100, 100, 100, 107, 100, 100, 100, 100,
  ]);
  expect(order).toEqual([0, 1]);
});

it("honors blocking sequences, child filters and nested pair flags independently", () => {
  const block = words(3, 1, 0, 8, 1, 1, 2);
  const selected = context();
  selected.resolve = () => ({
    ...lookup(2, words(1, 18, 4, 0, 1, 12, 1, 3, -5, 1, 1, 2)),
    flags: 8,
  });
  const glyphs = [glyph(2, 100), glyph(9), glyph(3)];
  const position = () =>
    applyGpos(glyphs, [selected], classes, new WorkBudget(0), false);
  selected.subtables.unshift(block);
  position();
  expect(glyphs[0].advance).toBe(100);
  selected.subtables.shift();
  position();
  expect(glyphs[0].advance).toBe(95);
  selected.resolve = () => ({
    ...lookup(1, words(1, 8, 4, 15, 1, 1, 2)),
    flags: 2,
  });
  position();
  expect(glyphs[0].advance).toBe(95);
});

it("bounds contextual actions, rejects malformed targets and terminates recursion", () => {
  const use = (selected: LayoutLookup) => apply([glyph(2)], selected);
  expect(() => use(context(1))).toThrow(/sequence index/);
  expect(() => use(context())).toThrow(/resolver/);
  const nested = context();
  nested.resolve = () => lookup(9);
  expect(() => use(nested)).toThrow(/nested GPOS type/);
  nested.resolve = () => nested;
  expect(() => use(nested)).toThrow(/recursion limit/);
  const budget = new WorkBudget(0);
  budget.spend(budget.remaining - 4);
  expect(() =>
    applyGpos([glyph(2)], [nested], undefined, budget, false),
  ).toThrow(/work/);
  expect(() => use(lookup(7, words(3, 1, 2, 8, 1, 1, 2)))).toThrow(/Truncated/);
});

// Two cursive glyphs sharing entry (10,2) and exit (80,9) anchors.
function joins(flags = 0) {
  return {
    ...lookup(
      3,
      words(1, 14, 2, 22, 28, 22, 28, 1, 2, 1, 2, 1, 10, 2, 1, 80, 9),
    ),
    flags,
  };
}

it("aligns cursive entry and exit anchors across marks and resolves long RTL chains iteratively", () => {
  const glyphs = [glyph(1, 100), glyph(9), glyph(2, 100), glyph(1, 100)];
  applyGpos(
    glyphs,
    [joins(8), lookup(4, attachment(9, 1))],
    classes,
    new WorkBudget(0),
    false,
  );
  expect(glyphs.map((g) => [g.advance, g.x, g.y])).toEqual([
    [80, 0, 0],
    [0, -71, 18],
    [70, -10, 7],
    [90, -10, 14],
  ]);
  const rtl = Array.from({ length: 16000 }, () => glyph(1, 100));
  applyGpos(rtl, [joins(1)], undefined, new WorkBudget(0), true);
  expect(rtl[0]).toMatchObject({
    advance: 20,
    x: -80,
    y: -7 * (rtl.length - 1),
  });
  expect(rtl[1]).toMatchObject({
    advance: -70,
    x: -80,
    y: -7 * (rtl.length - 2),
  });
  expect(rtl.at(-1)).toMatchObject({ advance: 10, x: 0, y: 0 });
});

it("honors cursive lookup direction independently of run direction", () => {
  const result = apply([glyph(1, 100), glyph(2, 100)], joins(), joins(1));
  expect(result).toEqual([
    [80, 0, -7],
    [90, -10, 0],
  ]);
  expect(() =>
    apply([glyph(1), glyph(2)], joins(1), lookup(4, attachment(2, 1))),
  ).toThrow(/Cyclic/);
});

it("skips missing cursive anchors and refuses malformed coverage and record arrays", () => {
  const use = (selected: LayoutLookup) =>
    apply([glyph(3), glyph(1, 100), glyph(2, 100)], selected);
  for (const offset of [8, 10]) {
    const selected = joins();
    selected.subtables[0].setUint16(offset, 0);
    expect(use(selected)).toEqual([
      [0, 0, 0],
      [100, 0, 0],
      [100, 0, 0],
    ]);
  }
  for (const [at, value, reason] of [
    [0, 2, /format/],
    [4, 1, /coverage/],
    [4, 99, /Truncated/],
    [22, 5, /anchor/],
  ] as const) {
    const selected = joins();
    selected.subtables[0].setUint16(at, value);
    expect(() => use(selected)).toThrow(reason);
  }
  const selected = joins();
  selected.subtables[0].setUint16(4, 1);
  expect(() =>
    apply([glyph(2), glyph(1)], {
      ...context(),
      resolve: () => selected,
      subtables: [words(3, 1, 1, 12, 0, 0, 1, 1, 1)],
    }),
  ).toThrow(/coverage/);
});
