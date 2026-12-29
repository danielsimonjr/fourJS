import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readTableDirectory } from "../src/sfnt/directory.js";
import { readGdefClasses } from "../src/sfnt/gdef.js";
import { applyGsub } from "../src/sfnt/gsub.js";
import {
  readLayout,
  type LayoutGlyph,
  type LayoutLookup,
} from "../src/sfnt/layout.js";
import { WorkBudget } from "../src/sfnt/work-budget.js";

function words(...values: number[]) {
  const table = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((v, i) => table.setUint16(2 * i, v));
  return table;
}

function run(...ids: number[]): LayoutGlyph[] {
  return ids.map((id, cluster) => ({ id, cluster, x: 0, y: 0, advance: 0 }));
}

function lookup(type: number, ...subtables: DataView[]): LayoutLookup {
  return { type, flags: 0, features: [], subtables };
}

function shape(glyphs: LayoutGlyph[], ...lookups: LayoutLookup[]) {
  applyGsub(glyphs, lookups, undefined, new WorkBudget(0), 100);
  return glyphs.map((g) => g.id);
}

function reference(
  name: string,
  script: string,
  features: string[],
  glyphs: LayoutGlyph[],
) {
  const bytes = readFileSync(
    new URL(
      `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
      import.meta.url,
    ),
  );
  const tables = readTableDirectory(bytes);
  const budget = new WorkBudget(bytes.length);
  const selected = readLayout(
    tables.get("GSUB")!,
    script,
    new Set(features),
    budget,
    7,
  );
  applyGsub(
    glyphs,
    selected,
    readGdefClasses(tables),
    budget,
    tables.get("maxp")!.getUint16(4),
  );
  return glyphs.map((g) => [g.id, g.cluster]);
}

it("matches Noto Sans ffi before ff, fi and trailing partial matches", () => {
  expect(
    reference(
      "NotoSans",
      "latn",
      ["liga"],
      run(73, 73, 76, 73, 73, 73, 76, 73),
    ),
  ).toEqual([
    [1654, 0],
    [1651, 3],
    [1652, 5],
    [73, 7],
  ]);
  expect(reference("NotoSans", "latn", [], run(73, 73, 76))).toEqual([
    [73, 0],
    [73, 1],
    [76, 2],
  ]);
});

it("matches the pinned Noto Sans Arabic salaam forms and lam-alef ligature", () => {
  const glyphs = run(1081, 666, 46, 770);
  glyphs.forEach((g, i) => (g.form = ["init", "medi", "fina", "isol"][i]));
  expect(
    reference(
      "NotoSansArabic",
      "arab",
      ["isol", "init", "medi", "fina", "rlig"],
      glyphs,
    ),
  ).toEqual([
    [1083, 0],
    [705, 1],
    [770, 3],
  ]);
});

it("gates joining forms, honors shared features and never reapplies a lookup to its output", () => {
  const delta = lookup(1, words(1, 6, -1, 1, 2, 3, 4));
  delta.features = ["medi", "init"];
  const glyphs = run(4, 4, 4, 4);
  glyphs[0].form = "init";
  glyphs[1].form = "medi";
  glyphs[2].form = "fina";
  expect(shape(glyphs, delta)).toEqual([3, 3, 4, 4]);
  delta.features.push("ccmp");
  expect(shape(glyphs, delta)).toEqual([2, 2, 3, 3]);
});

it("applies indexed, multiple and first alternate replacements in lookup order", () => {
  const glyphs = run(1, 2, 3);
  expect(
    shape(
      glyphs,
      lookup(9, words()),
      lookup(1, words(2, 10, 2, 8, 9, 1, 2, 1, 2)),
      lookup(2, words(1, 8, 1, 14, 1, 1, 9, 3, 11, 12, 13)),
      lookup(3, words(1, 8, 1, 14, 1, 1, 11, 2, 81, 82)),
    ),
  ).toEqual([8, 81, 12, 13, 3]);
  expect(glyphs.map((g) => g.cluster)).toEqual([0, 1, 1, 1, 2]);
});

const lig = words(1, 8, 1, 14, 1, 1, 1, 1, 4, 90, 3, 2, 3);
it("keeps ligature misses, cache collisions and work charges identical on reuse", () => {
  const join = lookup(4, lig);
  // Glyphs 65 and 1 share a cache slot. Include a failed partial match both
  // before and after the first substitution, plus a trailing partial match.
  const evaluate = () => {
    const glyphs = run(65, 1, 4, 1, 2, 3, 1, 4, 65, 1, 2, 3, 1);
    const budget = new WorkBudget(0);
    applyGsub(glyphs, [join], undefined, budget, 100);
    return { glyphs, remaining: budget.remaining };
  };
  const first = evaluate();
  expect(first.glyphs.map((g) => g.id)).toEqual([
    65, 1, 4, 90, 1, 4, 65, 90, 1,
  ]);
  expect(evaluate()).toEqual(first);
});

it("applies the same joining masks to cold and reused single-subtable lookups", () => {
  for (const features of [["init"], ["init", "medi"]]) {
    const delta = lookup(1, words(1, 6, -1, 1, 2, 3, 4));
    delta.features = features;
    for (let pass = 0; pass < 2; pass++) {
      const glyphs = run(3, 3, 4, 4, 3);
      glyphs[1].form = "init";
      glyphs[2].form = "medi";
      glyphs[3].form = "fina";
      glyphs[4].form = "init";
      expect(shape(glyphs, delta)).toEqual([
        3,
        2,
        features.length === 1 ? 4 : 3,
        4,
        2,
      ]);
    }
  }
});

it("keeps skipped marks attached to their components and tries the next subtable on a miss", () => {
  const gdef = readGdefClasses(
    new Map([
      ["maxp", words(1, 0, 100)],
      ["GDEF", words(1, 0, 12, 0, 0, 0, 1, 9, 1, 3)],
    ]),
  );
  const glyphs = run(9, 1, 9, 2, 9, 9, 3, 1, 2);
  const shorter = words(1, 8, 1, 14, 1, 1, 1, 1, 4, 91, 2, 2);
  const join = lookup(4, lig, shorter);
  join.flags = 8;
  applyGsub(glyphs, [join], gdef, new WorkBudget(0), 100);
  expect(glyphs.map((g) => [g.id, g.cluster, g.ligatureComponent])).toEqual([
    [9, 0, undefined],
    [90, 1, undefined],
    [9, 1, 0],
    [9, 1, 1],
    [9, 1, 1],
    [91, 7, undefined],
  ]);
  expect(shape(run(1, 2, 8), join)).toEqual([91, 8]);
  expect(shape(run(1, 9, 2, 3), join)).toEqual([1, 9, 2, 3]);
});

it("rejects malformed GSUB records and out-of-font substitutions", () => {
  for (const entry of [
    lookup(1, words(3)),
    lookup(1, words(1, 0)),
    lookup(1, words(1, 6, -2, 1, 1, 1)),
    lookup(1, words(2, 6, 0, 1, 1, 1)),
    lookup(2, words(1, 6, 0, 1, 1, 1)),
    lookup(3, words(1, 8, 1, 0, 1, 1, 1)),
    lookup(2, words(1, 8, 1, 14, 1, 1, 1, 0)),
    lookup(2, words(1, 8, 1, 14, 1, 1, 1, 2, 1)),
    lookup(4, words(1, 8, 1, 14, 1, 1, 1, 1, 4, 90, 1)),
    lookup(4, words(1, 8, 1, 14, 1, 1, 1, 1, 4, 90, 3, 2)),
  ])
    expect(() => shape(run(1), entry)).toThrow(/GSUB/);
});

it("bounds repeated expansion and charges candidate visits without mutating a failed run", () => {
  const glyphs = run(1, 2, 3);
  const duplicate = lookup(2, words(1, 8, 1, 14, 1, 1, 1, 2, 1, 1));
  expect(() =>
    shape(glyphs, ...Array.from({ length: 17 }, () => duplicate)),
  ).toThrow(/expansion/);
  const budget = new WorkBudget(0);
  budget.spend((1 << 20) - 7);
  expect(() =>
    applyGsub(glyphs, [lookup(4, lig)], undefined, budget, 100),
  ).toThrow(/too much work/);
  expect(glyphs).toEqual(run(1, 2, 3));
});

it("resolves Noto Sans contextual ccmp and ordn targets outside the active feature list", () => {
  expect(reference("NotoSans", "latn", ["ccmp"], run(76, 2660, 76))).toEqual([
    [1766, 0],
    [2660, 1],
    [76, 2],
  ]);
  expect(reference("NotoSans", "latn", ["ordn"], run(19, 36, 36))).toEqual([
    [19, 0],
    [108, 1],
    [36, 2],
  ]);
});
