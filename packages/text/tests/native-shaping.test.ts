import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { NativeShapingEngine } from "../src/native-shaping.js";
import { readTableDirectory } from "../src/sfnt/directory.js";
import { applyKern } from "../src/sfnt/kern.js";
import { WorkBudget } from "../src/sfnt/work-budget.js";

function font(name = "dejavu-shaping.ttf") {
  return readFileSync(
    new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
  );
}

it("owns the bytes, validates the caller and releases registered fonts", () => {
  const engine = new NativeShapingEngine();
  const bytes = font();
  expect(() => engine.addFont(bytes, { maximumFontBytes: 32 })).toThrow();
  expect(() => engine.addFont(new Uint8Array())).toThrow(
    "Invalid OpenType font",
  );
  const fontId = engine.addFont(bytes);
  bytes.fill(0);
  const query = { fontId, text: "AV" };
  expect(
    engine.shape({ ...query, features: { kern: 1 }, language: "en-GB" })[0]
      .glyphs[0].advanceX,
  ).toBe(620);
  expect(() => engine.shape({ ...query, features: { kern: -1 } })).toThrow(
    "Invalid feature",
  );
  expect(() => engine.shape({ ...query, features: { invalid: 1 } })).toThrow(
    "Invalid feature",
  );
  expect(() => engine.shape({ ...query, features: { liga: 0.5 } })).toThrow(
    "Invalid feature",
  );
  expect(() => engine.shape({ ...query, language: "α" })).toThrow("ASCII");
  expect(() => engine.shape({ ...query, direction: "ttb" })).toThrow();
  expect(() =>
    engine.shape({ ...query, fontIds: [fontId, "missing"] }),
  ).toThrow("unknown font");
  engine.removeFont(fontId);
  expect(() => engine.shape(query)).toThrow("unknown font");
  engine.dispose();
  engine.dispose();
  expect(() => engine.addFont(font())).toThrow("Disposed");
});

it("rejects invalid metrics and malformed layout tables", () => {
  const engine = new NativeShapingEngine();
  for (const em of [0, 20000]) {
    const bytes = font();
    readTableDirectory(bytes).get("head")?.setUint16(18, em);
    expect(() => engine.addFont(bytes)).toThrow("Invalid OpenType font");
  }
  const bytes = font();
  readTableDirectory(bytes).get("GSUB")?.setUint16(4, 65535);
  const fontId = engine.addFont(bytes);
  expect(() => engine.shape({ fontId, text: "AV" })).toThrow(
    "Invalid OpenType layout",
  );
});

it("uses the uncovered scalar once and decomposes only if coverage improves", () => {
  const engine = new NativeShapingEngine();
  const fontId = engine.addFont(font("cubic-test.otf"));
  const glyphs = engine.shape({ fontId, text: "Cé" })[0].glyphs;
  expect(glyphs.map((g) => g.glyphId)).toEqual([1, 0]);
  const second = engine.addFont(font());
  expect(engine.shape({ fontId: second, text: "ί" })[0].glyphs).toHaveLength(1);
  expect(
    engine.shape({ fontId: second, text: "ά" })[0].glyphs.map((g) => g.cluster),
  ).toEqual([0, 0]);
  expect(engine.shape({ fontId: second, text: "" })[0].glyphs).toEqual([]);
});

function pairTable(...records: number[][]) {
  const view = new DataView(new ArrayBuffer(4 + 20 * records.length));
  view.setUint16(2, records.length);
  for (const [i, [flags, value]] of records.entries()) {
    const at = 4 + 20 * i;
    view.setUint16(at + 2, 20);
    view.setUint16(at + 4, flags);
    view.setUint16(at + 6, 1);
    view.setUint16(at + 14, 1);
    view.setUint16(at + 16, 2);
    view.setInt16(at + 18, value);
  }
  return view;
}

it("combines horizontal kern pairs, honors override and splits odd values", () => {
  const glyphs = [1, 2, 3].map((id) => ({
    id,
    advance: 100,
    cluster: id,
    x: 0,
    y: 0,
  }));
  const budget = new WorkBudget(0);
  applyKern(glyphs, pairTable([1, 10], [9, -10], [1, -3], [0, -20]), budget);
  expect(glyphs.map((g) => [g.advance, g.x])).toEqual([
    [93, 0],
    [94, -6],
    [100, 0],
  ]);
  const table = pairTable([1, 10]);
  table.setUint16(0, 1);
  applyKern(glyphs, table, budget);
  expect(glyphs[0].advance).toBe(93);
  table.setUint16(0, 0);
  for (const length of [5, 21, 18]) {
    table.setUint16(6, length);
    expect(() => applyKern(glyphs, table, budget)).toThrow(/kern/);
  }
});
