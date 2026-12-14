import { expect, it } from "vitest";
import { buildGlyphAtlas, layoutText, wrapToWidth } from "../src/index.js";
import {
  normalizeTextSpans,
  spanIndexForUtf16,
} from "../src/text-layout-support.js";
const atlas = buildGlyphAtlas();
it("orders and covers UTF-16 gaps without mutating the input", () => {
  const middle = { start: 1, end: 3, size: 2 };
  const spans = normalizeTextSpans("A😀B", [middle]);
  expect(spans).toEqual([{ start: 0, end: 1 }, middle, { start: 3, end: 4 }]);
  expect(spanIndexForUtf16(spans, 2)).toBe(1);
  expect(spanIndexForUtf16(spans, 3)).toBe(2);
  expect(() => spanIndexForUtf16(spans, -1)).toThrow(RangeError);
  expect(() => spanIndexForUtf16(spans, 4)).toThrow(RangeError);
  expect(normalizeTextSpans("AB")).toEqual([{ start: 0, end: 2 }]);
  expect(normalizeTextSpans("")).toEqual([]);
  expect(() =>
    normalizeTextSpans("ABCD", [
      { start: 2, end: 4 },
      { start: 0, end: 3 },
    ]),
  ).toThrow(RangeError);
});
it.each(["😀", "é", "👨‍👩‍👦"])("rejects a split cluster %s", (text) => {
  expect(() =>
    layoutText(text, atlas, { size: 1, spans: [{ start: 0, end: 1 }] }),
  ).toThrow(/grapheme/);
  expect(
    normalizeTextSpans(text, [{ start: 0, end: text.length }]),
  ).toHaveLength(1);
});
it("rejects malformed ranges, metrics, colors and fonts before layout", () => {
  for (const fields of [
    { start: -1 },
    { end: 0 },
    { end: 3 },
    { start: 0.5 },
    { size: 0 },
    { size: Infinity },
    { baselineShift: NaN },
    { letterSpacing: Infinity },
    { color: [0, 0, 1, 2] as const },
    { fontId: "f" },
  ]) {
    expect(() =>
      layoutText("AB", atlas, {
        size: 1,
        spans: [{ start: 0, end: 1, ...fields }],
      }),
    ).toThrow(RangeError);
  }
});
it("charges spacing only between glyphs on the same line", () => {
  const item = { advance: 2, breakAfter: false, breakBefore: false };
  expect(wrapToWidth([item, item], 4, 0)).toHaveLength(1);
  expect(
    wrapToWidth([{ ...item, trailingSpacing: 5 }, item], 4, 0),
  ).toHaveLength(2);
});
