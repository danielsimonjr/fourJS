import { expect, it } from "vitest";
import { applyGsub } from "../src/sfnt/gsub.js";
import { readGdefClasses } from "../src/sfnt/gdef.js";
import { type LayoutGlyph, type LayoutLookup } from "../src/sfnt/layout.js";
import { WorkBudget } from "../src/sfnt/work-budget.js";

function words(...values: number[]) {
  const table = new DataView(new ArrayBuffer(2 * values.length));
  values.forEach((v, i) => table.setUint16(2 * i, v));
  return table;
}
function run(...ids: number[]): LayoutGlyph[] {
  return ids.map((id, cluster) => ({ id, cluster, advance: 0, x: 0, y: 0 }));
}
const gdef = readGdefClasses(
  new Map([
    ["maxp", words(1, 0, 100)],
    ["GDEF", words(1, 0, 12, 0, 0, 0, 1, 9, 1, 3)],
  ]),
);
function shape(glyphs: LayoutGlyph[], lookup: LayoutLookup) {
  applyGsub(glyphs, [lookup], gdef, new WorkBudget(0), 100);
  return glyphs.map((g) => g.id);
}
function lookup(
  type: number,
  table: DataView,
  ...children: LayoutLookup[]
): LayoutLookup {
  return {
    type,
    flags: 8,
    features: [],
    subtables: [table],
    resolve: (i) => children[i],
  };
}
function delta(id: number) {
  return lookup(1, words(1, 6, 10, 1, 1, id));
}
function context(ids: number[], records: number[]) {
  const base = 2 * (3 + ids.length + records.length);
  return words(
    3,
    ids.length,
    records.length / 2,
    ...ids.map((_, i) => base + 6 * i),
    ...records,
    ...ids.flatMap((id) => [1, 1, id]),
  );
}
it("targets only the requested positions and skips ignored marks in the parent and child", () => {
  const sub = lookup(5, context([1, 2], [1, 0]), delta(2));
  expect(shape(run(2, 1, 9, 2, 2, 1), sub)).toEqual([2, 1, 9, 12, 2, 1]);
  sub.flags = 0;
  sub.subtables = [context([1, 9], [1, 0])];
  expect(shape(run(1, 9), sub)).toEqual([1, 9]);
  sub.features = ["init"];
  expect(shape(run(1, 9), sub)).toEqual([1, 9]);
});
it("matches nested contexts at their targets, consumes blocking rules, and retries missed subtables", () => {
  const sub = lookup(
    5,
    context([1, 1], []),
    lookup(5, context([1], [0, 0]), delta(1)),
  );
  sub.subtables.push(context([1], [0, 0]));
  expect(shape(run(1, 1, 1), sub)).toEqual([1, 1, 11]);
  sub.resolve = () => delta(2);
  expect(shape(run(1), sub)).toEqual([1]);
});
it("reindexes a sequence after expansion and ligature substitution while retaining marks and clusters", () => {
  const split = lookup(2, words(1, 8, 1, 14, 1, 1, 1, 2, 4, 5));
  const lig = lookup(4, words(1, 8, 1, 14, 1, 1, 1, 1, 4, 7, 2, 2));
  const first = run(1, 9, 2, 3, 2);
  expect(
    shape(first, lookup(5, context([1, 2, 3], [0, 0, 2, 1]), split, delta(2))),
  ).toEqual([4, 5, 9, 12, 3, 2]);
  expect(first.map((g) => g.cluster)).toEqual([0, 0, 1, 2, 3, 4]);
  const second = run(1, 9, 2, 3, 3);
  expect(
    shape(second, lookup(5, context([1, 2, 3], [0, 0, 1, 1]), lig, delta(3))),
  ).toEqual([7, 9, 13, 3]);
  expect(second.map((g) => g.cluster)).toEqual([0, 0, 3, 4]);
  expect(shape(run(1), lookup(5, context([1], [0, 0]), split))).toEqual([4, 5]);
});
it("uses the first matching glyph rule within a rule set", () => {
  const sub = lookup(
    5,
    words(1, 8, 1, 14, 1, 1, 1, 2, 6, 12, 2, 0, 3, 2, 1, 2, 1, 0),
    delta(2),
  );
  expect(shape(run(1, 3, 1, 2), sub)).toEqual([1, 3, 1, 12]);
  expect(shape(run(1, 4), sub)).toEqual([1, 4]);
  expect(shape(run(1), lookup(5, words(1, 8, 1, 0, 1, 1, 1)))).toEqual([1]);
});
it("matches chained glyph rules nearest first and checks lookahead after the input", () => {
  const sub = lookup(
    6,
    words(1, 8, 1, 14, 1, 1, 1, 1, 4, 2, 3, 4, 2, 2, 1, 5, 1, 0, 0),
    delta(1),
  );
  expect(shape(run(4, 3, 1, 2, 5), sub)).toEqual([4, 3, 11, 2, 5]);
  expect(shape(run(3, 4, 1, 2, 5), sub)).toEqual([3, 4, 1, 2, 5]);
  expect(shape(run(4, 3, 1, 2, 6), sub)).toEqual([4, 3, 1, 2, 6]);
});
it("selects by class with a separate coverage gate", () => {
  const sub = lookup(
    5,
    words(2, 12, 18, 2, 0, 30, 1, 1, 1, 1, 1, 3, 1, 2, 2, 1, 4, 2, 1, 2, 0, 0),
    delta(1),
  );
  expect(shape(run(1, 3, 1, 2, 1, 4), sub)).toEqual([11, 3, 11, 2, 1, 4]);
});
it("reads coverage sets for chained input, backtrack and lookahead with skipped marks", () => {
  const sub = lookup(
    6,
    words(3, 1, 20, 1, 26, 1, 32, 1, 0, 0, 1, 1, 3, 1, 1, 1, 1, 1, 2),
    delta(1),
  );
  expect(shape(run(3, 9, 1, 9, 2), sub)).toEqual([3, 9, 11, 9, 2]);
});
it("matches reverse chaining against already substituted glyphs to the right", () => {
  const sub = lookup(8, words(1, 14, 0, 1, 20, 1, 2, 1, 1, 1, 1, 1, 2));
  expect(shape(run(1, 1, 9, 2, 1), sub)).toEqual([2, 2, 9, 2, 1]);
  sub.features = ["medi"];
  expect(shape(run(1, 2), sub)).toEqual([1, 2]);
  sub.features = [];
  sub.subtables = [words(1, 14, 1, 20, 0, 1, 3, 1, 1, 1, 1, 1, 2)];
  expect(shape(run(1, 2, 1), sub)).toEqual([1, 2, 3]);
});
it("rejects malformed context tables and unresolved or invalid targets", () => {
  const missing = lookup(5, context([1], [0, 0]));
  delete missing.resolve;
  for (const item of [
    missing,
    lookup(5, context([1], [1, 0])),
    lookup(5, context([1], [0, 0]), lookup(8, words())),
    lookup(5, words(0)),
    lookup(5, words(1, 0)),
    lookup(5, words(3, 0)),
    lookup(5, words(3, 1, 2, 8, 1, 1, 1)),
    lookup(5, words(1, 6, 0, 1, 1, 1)),
    lookup(8, words(2)),
    lookup(8, words(1, 10, 0, 0, 0, 1, 1, 1)),
  ])
    expect(() => shape(run(1), item)).toThrow(/GSUB|OpenType/);
});
it("bounds recursion and charges repeated tail shifts without publishing partial output", () => {
  const loop = lookup(5, context([1], [0, 0]));
  loop.resolve = () => loop;
  expect(() => shape(run(1), loop)).toThrow(/recursion/);
  const split = lookup(2, words(1, 8, 1, 14, 1, 1, 1, 2, 1, 1));
  const glyphs = run(...Array<number>(1600).fill(1));
  expect(() => shape(glyphs, lookup(5, context([1], [0, 0]), split))).toThrow(
    /too much work/,
  );
  expect(glyphs).toHaveLength(1600);
});
