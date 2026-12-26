import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readTableDirectory } from "../src/sfnt/directory.js";
import { readGdefClasses } from "../src/sfnt/gdef.js";
import {
  coverageIndex,
  classValue,
  ignoredGlyph,
  readLayout,
} from "../src/sfnt/layout.js";
import { WorkBudget } from "../src/sfnt/work-budget.js";

function words(...values: number[]) {
  const table = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((value, i) => table.setUint16(i * 2, value));
  return table;
}
function tag(text: string) {
  return [
    (text.charCodeAt(0) << 8) + text.charCodeAt(1),
    (text.charCodeAt(2) << 8) + text.charCodeAt(3),
  ];
}
const glyph = (id: number) => ({ id, x: 0, y: 0, cluster: 0, advance: 0 });
const budget = () => new WorkBudget(0);

it("searches both coverage and class formats at relative offsets", () => {
  const coverage = words(0, 1, 3, 5, 9, 12);
  expect([4, 5, 9, 12, 13].map((id) => coverageIndex(coverage, 2, id))).toEqual(
    [-1, 0, 1, 2, -1],
  );
  const ranges = words(2, 2, 4, 8, 2, 15, 17, 7);
  expect(
    [0, 4, 8, 9, 16, 20].map((id) => coverageIndex(ranges, 0, id)),
  ).toEqual([-1, 2, 6, -1, 8, -1]);
  expect([8, 10, 15].map((id) => classValue(ranges, 0, id))).toEqual([2, 0, 7]);
  const classes = words(0, 1, 5, 2, 3, 8);
  expect([4, 5, 6, 7].map((id) => classValue(classes, 2, id))).toEqual([
    0, 3, 8, 0,
  ]);
  expect(() => classValue(words(3), 0, 1)).toThrow(/class format/);
  expect(() => coverageIndex(words(3), 0, 1)).toThrow(/coverage format/);
  expect(() => classValue(words(2, 1, 5, 4, 8), 0, 1)).toThrow(/Reversed/);
  expect(() => coverageIndex(words(1, 65535, 0), 0, 0)).toThrow(/Truncated/);
});

it("selects the Noto Arabic mark sets and filters different marks per lookup", () => {
  const bytes = readFileSync(
    new URL(
      "../../../tests/fixtures/fonts/NotoSansArabic-Regular.ttf",
      import.meta.url,
    ),
  );
  const tables = readTableDirectory(bytes);
  const gdef = readGdefClasses(tables);
  const lookups = readLayout(
    tables.get("GPOS") as DataView,
    "arab",
    new Set(["mkmk"]),
    budget(),
    9,
  );
  expect(lookups.map((lookup) => lookup.flags)).toEqual([16, 65552]);
  expect(
    lookups.map(({ flags }) =>
      [609, 1228].map((id) => ignoredGlyph(glyph(id), flags, gdef)),
    ),
  ).toEqual([
    [false, true],
    [true, false],
  ]);
  expect(ignoredGlyph(glyph(609), 8 | 16, gdef)).toBe(true);
  expect(ignoredGlyph(glyph(609), 0xff10, gdef)).toBe(false);
  expect(ignoredGlyph(glyph(609), 0, gdef)).toBe(false);
  expect(ignoredGlyph(glyph(609), 256, gdef)).toBe(true);
  expect(ignoredGlyph(glyph(1085), 2, gdef)).toBe(true);
  expect(ignoredGlyph(glyph(705), 4, gdef)).toBe(true);
  expect(ignoredGlyph(glyph(0), 14, undefined)).toBe(false);
  expect(() => ignoredGlyph(glyph(609), 16 + 2 * 65536, gdef)).toThrow(
    /mark set/,
  );
});

it("refuses a mark set with no coverage offset", () => {
  const gdef = readGdefClasses(
    new Map([
      ["GDEF", words(1, 2, 0, 0, 0, 0, 14, 1, 1, 0, 0)],
      ["maxp", words(1, 0, 1)],
    ]),
  );
  expect(() => gdef?.inMarkSet(0, 0)).toThrow(/mark coverage/);
});

// One script with default and Turkish LangSys, two features and two lookups.
// The default requires liga, which refers to the two lookups in reverse order.
function layout() {
  return words(
    1,
    1,
    14,
    48,
    80,
    0,
    0,
    // 14 ScriptList
    1,
    ...tag("DFLT"),
    8,
    // 22 Script
    10,
    1,
    ...tag("TRK "),
    18,
    // 32 DefaultLangSys, 40 Turkish LangSys
    0,
    0,
    1,
    1,
    0,
    65535,
    1,
    0,
    // 48 FeatureList (14-byte header + 8-byte and 6-byte features + padding)
    2,
    ...tag("liga"),
    14,
    ...tag("kern"),
    22,
    0,
    2,
    1,
    0,
    0,
    1,
    0,
    0,
    0,
    // 80 LookupList, 86 regular, 96 extension with two subtables
    2,
    6,
    16,
    1,
    8,
    1,
    8,
    11,
    7,
    0,
    2,
    10,
    20,
    1,
    4,
    0,
    8,
    22,
    1,
    4,
    0,
    8,
    33,
  );
}

function select(table: DataView, language?: string, script = "latn") {
  return readLayout(table, script, new Set(["kern"]), budget(), 7, language);
}

it("applies required and selected features once in lookup order and unwraps extensions", () => {
  const selected = select(layout(), "ENG ");
  expect(
    selected.map(({ type, flags, features, subtables }) => [
      type,
      flags,
      features,
      subtables.map((sub) => sub.getUint16(0)),
    ]),
  ).toEqual([
    [1, 8, ["liga", "kern"], [11]],
    [4, 0, ["liga"], [22, 33]],
  ]);
  expect(select(layout(), "TRK ", "DFLT")).toEqual([]);
  const missing = layout();
  missing.setUint16(22, 0);
  expect(select(missing)).toEqual([]);
  const unrelated = layout();
  unrelated.setUint16(16, 0x6172);
  expect(select(unrelated)).toEqual([]);
  missing.setUint16(14, 0);
  expect(select(missing)).toEqual([]);
});

it("rejects invalid lookup offsets, table versions and extension chains", () => {
  const broken = (offset: number, value: number) => {
    const table = layout();
    table.setUint16(offset, value);
    return () => select(table);
  };
  expect(broken(0, 2)).toThrow(/version/);
  expect(broken(4, 0)).toThrow(/offset/);
  expect(broken(34, 2)).toThrow(/feature index/);
  expect(broken(66, 2)).toThrow(/lookup index/);
  expect(broken(90, 0)).toThrow(/Empty/);
  expect(broken(92, 65535)).toThrow(/Truncated/);
  for (const [offset, value] of [
    [106, 2],
    [108, 7],
    [112, 0],
    [118, 1],
  ])
    expect(broken(offset, value)).toThrow(/extension/);
});

it("charges the budget for each referenced subtable before allocating views", () => {
  const work = budget();
  work.spend((1 << 20) - 300);
  expect(() =>
    readLayout(layout(), "latn", new Set(["kern"]), work, 7),
  ).toThrow(/too much work/);
});

it.each([7, 9])(
  "resolves contextual actions outside the selected features (extension type %i)",
  (extension) => {
    const table = layout();
    // Select kern only. Its first lookup can reference the unselected second.
    table.setUint16(34, 65535);
    table.setUint16(86, extension - 2);
    table.setUint16(96, extension);
    table.setUint16(108, extension - 1);
    table.setUint16(118, extension - 1);
    const initial = budget();
    const selected = readLayout(
      table,
      "latn",
      new Set(["kern"]),
      initial,
      extension,
    );
    expect(selected).toHaveLength(1);
    initial.spend((1 << 20) - 200);
    const work = budget();
    work.spend((1 << 20) - 384);
    const action = selected[0].resolve?.(1, work);
    expect(action?.features).toEqual([]);
    expect(action?.type).toBe(extension - 1);
    expect(action?.subtables.map((view) => view.getUint16(0))).toEqual([
      22, 33,
    ]);
    // Even a cycle reads one lookup at a time, charging only this shaping run.
    const cycle = action?.resolve?.(0, work);
    expect(cycle?.flags).toBe(8);
    expect(() => cycle?.resolve?.(1, work)).toThrow(/too much work/);
    expect(selected[0].resolve?.(1, budget())?.type).toBe(extension - 1);
  },
);

it("rejects invalid nested lookup references and omits resolvers on ordinary lookups", () => {
  const table = layout();
  table.setUint16(86, 5);
  const [context, ordinary] = select(table);
  expect(ordinary).not.toHaveProperty("resolve");
  expect(context.resolve?.(1, budget())).toEqual({ ...ordinary, features: [] });
  for (const index of [-1, 0.5, 2]) {
    expect(() => context.resolve?.(index, budget())).toThrow(/lookup index/);
  }
  table.setUint16(84, 0);
  expect(() => context.resolve?.(1, budget())).toThrow(/offset/);
});
