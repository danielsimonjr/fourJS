import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FourError } from "@fourjs/core";
import { graphemeClusterBounds } from "../src/grapheme-cluster.js";
import { segmentTextByFontCoverage } from "../src/font-coverage-segment.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const SAMPLES = [
  "A\u0301",
  "\u0915\u093e",
  "\u0915\u0940",
  "\u0915\u200d\u0930",
  "\u0915\u200c\u093e",
  "\u262a\ufe0f",
  "\u{1F44D}\u{1F3FD}",
  "\u{1F1FA}\u{1F1F8}",
  "\u1100\u1161\u11A8",
  "\r\n",
  "A\r\nB",
  "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}",
];

function intlBounds(text: string): Array<[number, number]> {
  const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });
  return [...segmenter.segment(text)].map((part) => [
    part.index,
    part.index + part.segment.length,
  ]);
}

/**
 * Unicode 15.1.0 GraphemeBreakTest lines where a given ICU `Intl.Segmenter`
 * disagrees. Keys are `process.versions.icu`. An unlisted ICU version with
 * no diffs is treated as exact; an unlisted version that differs fails with
 * the actual lines (they must be recorded here, never skipped).
 *
 * ICU 78.2 (CI Node 22) and 78.3 (Bun): U+2701 ZWJ U+2701 is two clusters;
 * Unicode 15.1.0 GraphemeBreakTest expects one (GB11).
 */
const GB11_ZWJ_SCISSORS = Object.freeze([
  { line: 1199, sample: "÷ 2701 × 200D × 2701 ÷" },
]);
const GRAPHEME_BREAK_TEST_ICU_DIFFS: Readonly<
  Record<
    string,
    ReadonlyArray<{ readonly line: number; readonly sample: string }>
  >
> = Object.freeze({
  "78.2": GB11_ZWJ_SCISSORS,
  "78.3": GB11_ZWJ_SCISSORS,
});

function parseGraphemeBreakTestLine(
  line: string,
): { clusters: string[]; raw: string } | undefined {
  const body = line.replace(/#.*$/, "").trim();
  if (!body) return undefined;
  const tokens = body.split(/\s+/);
  const clusters: string[] = [];
  let current = "";
  for (const token of tokens) {
    if (token === "÷") {
      if (current.length) {
        clusters.push(current);
        current = "";
      }
      continue;
    }
    if (token === "×") continue;
    current += String.fromCodePoint(Number.parseInt(token, 16));
  }
  if (current.length) clusters.push(current);
  return { clusters, raw: body };
}

describe("UAX #29 grapheme clusters (Intl.Segmenter)", () => {
  it("matches Intl.Segmenter on Mc, ZWJ, ZWNJ, VS, modifiers, RI, Hangul, CRLF", () => {
    expect(typeof Intl.Segmenter).toBe("function");
    for (const text of SAMPLES) {
      expect(
        graphemeClusterBounds(text).map((b) => [b.start, b.end]),
        text,
      ).toEqual(intlBounds(text));
    }
  });

  it("keeps Hangul jamo, Prepend, Control, RI triples, empty and CRLF as Segmenter does", () => {
    const hangul = [
      "\u1100\u1100",
      "\u1100\u1161",
      "\u1100\uac00",
      "\u1100\uac01",
      "\uac00\u1161",
      "\uac00\u11a8",
      "\uac01\u11a8",
      "\u1161\u1161",
      "\u1161\u11a8",
      "\u11a8\u11a8",
      "\u0600A",
    ];
    for (const text of hangul) {
      expect(
        graphemeClusterBounds(text).map((b) => [b.start, b.end]),
        text,
      ).toEqual(intlBounds(text));
    }
    expect(graphemeClusterBounds("")).toEqual([]);
    expect(graphemeClusterBounds("\r")).toEqual([{ start: 0, end: 1 }]);
    expect(graphemeClusterBounds("\n")).toEqual([{ start: 0, end: 1 }]);
    expect(graphemeClusterBounds("\n\r").map((b) => [b.start, b.end])).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(
      graphemeClusterBounds("\u0000A").map((b) => [b.start, b.end]),
    ).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(
      graphemeClusterBounds("\u{1F1FA}\u{1F1F8}\u{1F1E6}").map((b) => [
        b.start,
        b.end,
      ]),
    ).toEqual([
      [0, 4],
      [4, 6],
    ]);
  });

  it("throws FourError when Intl.Segmenter is absent", () => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, "Segmenter");
    expect(descriptor?.configurable).toBe(true);
    Object.defineProperty(Intl, "Segmenter", {
      value: undefined,
      configurable: true,
    });
    try {
      expect(() => graphemeClusterBounds("A")).toThrow(FourError);
      expect(() => graphemeClusterBounds("A")).toThrow(/Intl\.Segmenter/);
    } finally {
      if (descriptor) Object.defineProperty(Intl, "Segmenter", descriptor);
    }
  });

  it("throws when fontIds is empty and uses the primary when no cmap hits", () => {
    expect(() => segmentTextByFontCoverage("A", [], () => true)).toThrow(
      /fontIds must not be empty/,
    );
    expect(
      segmentTextByFontCoverage("AB", ["primary", "secondary"], () => false),
    ).toEqual([Object.freeze({ fontId: "primary", start: 0, end: 2 })]);
    const mixed = segmentTextByFontCoverage("A\u0301B", ["p", "s"], (id, cp) =>
      id === "p" ? cp === 0x41 : true,
    );
    expect(mixed[0]?.fontId).toBe("p");
    expect(mixed[0]?.end).toBe("A\u0301".length);
    expect(mixed[1]?.fontId).toBe("s");
  });

  it("runs every Unicode 15.1.0 GraphemeBreakTest line against Intl.Segmenter", () => {
    const icu = process.versions.icu ?? "unknown";
    const path = join(
      ROOT,
      "packages/text/tests/fixtures/GraphemeBreakTest-15.1.0.txt",
    );
    const lines = readFileSync(path, "utf8").split(/\n/);
    const diffs: { line: number; sample: string }[] = [];
    let cases = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const parsed = parseGraphemeBreakTestLine(lines[i] ?? "");
      if (!parsed) continue;
      cases += 1;
      const text = parsed.clusters.join("");
      const got = graphemeClusterBounds(text).map((b) =>
        text.slice(b.start, b.end),
      );
      if (JSON.stringify(got) !== JSON.stringify(parsed.clusters)) {
        diffs.push({ line: i + 1, sample: parsed.raw });
      }
    }
    expect(cases).toBeGreaterThan(600);
    expect(
      diffs,
      `ICU ${icu} vs Unicode 15.1.0 GraphemeBreakTest; document each remaining line`,
    ).toEqual([...(GRAPHEME_BREAK_TEST_ICU_DIFFS[icu] ?? [])]);
  });
});
