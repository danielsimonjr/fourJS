import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
import {
  graphemeBreakClass,
  graphemeClusterBounds,
  graphemeClusterBoundsFromTables,
} from "../src/grapheme-cluster.js";
import { segmentTextByFontCoverage } from "../src/font-coverage-segment.js";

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

describe("UAX #29 grapheme clusters", () => {
  it("matches Intl.Segmenter on Mc, ZWJ, ZWNJ, VS, modifiers, RI, Hangul, CRLF", () => {
    expect("Segmenter" in Intl).toBe(true);
    for (const text of SAMPLES) {
      const fromTables = graphemeClusterBoundsFromTables(text).map((b) => [
        b.start,
        b.end,
      ]);
      expect(fromTables, text).toEqual(intlBounds(text));
      expect(
        graphemeClusterBounds(text).map((b) => [b.start, b.end]),
        text,
      ).toEqual(intlBounds(text));
    }
  });

  it("classifies Mc as SpacingMark, ZWJ/ZWNJ/VS/modifiers, Hangul, RI, CRLF", () => {
    expect(graphemeBreakClass(0x093e)).toBe("SpacingMark");
    expect(graphemeBreakClass(0x200d)).toBe("ZWJ");
    expect(graphemeBreakClass(0x200c)).toBe("Extend");
    expect(graphemeBreakClass(0xfe0f)).toBe("Extend");
    expect(graphemeBreakClass(0x1f3fd)).toBe("Extend");
    expect(graphemeBreakClass(0x1f1fa)).toBe("Regional_Indicator");
    expect(graphemeBreakClass(0x1100)).toBe("L");
    expect(graphemeBreakClass(0x1161)).toBe("V");
    expect(graphemeBreakClass(0x11a8)).toBe("T");
    expect(graphemeBreakClass(0xac00)).toBe("LV");
    expect(graphemeBreakClass(0xac01)).toBe("LVT");
    expect(graphemeBreakClass(0x0600)).toBe("Prepend");
    expect(graphemeBreakClass(0x0000)).toBe("Control");
    expect(graphemeBreakClass(0x0d)).toBe("CR");
    expect(graphemeBreakClass(0x0a)).toBe("LF");
    expect(graphemeBreakClass(0x20)).toBe("Other");
    expect(graphemeBreakClass(0x10ffff)).toBe("Other");
  });

  it("does not break Hangul L/V/T/LV/LVT syllables or Prepend attachments", () => {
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
        graphemeClusterBoundsFromTables(text).map((b) => [b.start, b.end]),
        text,
      ).toEqual(intlBounds(text));
    }
    expect(graphemeClusterBoundsFromTables("")).toEqual([]);
    expect(graphemeClusterBoundsFromTables("\r")).toEqual([
      { start: 0, end: 1 },
    ]);
    expect(graphemeClusterBoundsFromTables("\n")).toEqual([
      { start: 0, end: 1 },
    ]);
    expect(
      graphemeClusterBoundsFromTables("\n\r").map((b) => [b.start, b.end]),
    ).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(
      graphemeClusterBoundsFromTables("\u0000A").map((b) => [b.start, b.end]),
    ).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(
      graphemeClusterBoundsFromTables("\u{1F1FA}\u{1F1F8}\u{1F1E6}").map(
        (b) => [b.start, b.end],
      ),
    ).toEqual([
      [0, 4],
      [4, 6],
    ]);
  });

  it("keeps clusters together without Intl.Segmenter", () => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, "Segmenter");
    expect(descriptor?.configurable).toBe(true);
    Object.defineProperty(Intl, "Segmenter", {
      value: undefined,
      configurable: true,
    });
    try {
      expect("Segmenter" in Intl && Intl.Segmenter).toBeFalsy();
      const fonts = ["primary", "secondary"] as const;
      const text = "\u{1F44D}\u{1F3FD}";
      const segments = segmentTextByFontCoverage(text, fonts, (id, cp) =>
        id === "primary" ? cp === 0x1f44d : true,
      );
      expect(segments).toHaveLength(1);
      expect(segments[0]?.start).toBe(0);
      expect(segments[0]?.end).toBe(text.length);
      expect(graphemeClusterBounds("\r\n")).toEqual([{ start: 0, end: 2 }]);
      expect(graphemeClusterBounds("")).toEqual([]);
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

  it("reproduces grapheme-break-data.ts from Unicode 15.1.0 fixtures", () => {
    const generator = join(ROOT, "tools/generate-grapheme-break.mjs");
    const gbp = join(
      ROOT,
      "packages/text/tests/fixtures/GraphemeBreakProperty-15.1.0.txt",
    );
    const emoji = join(
      ROOT,
      "packages/text/tests/fixtures/emoji-data-15.1.0.txt",
    );
    const committed = readFileSync(
      join(ROOT, "packages/text/src/grapheme-break-data.ts"),
      "utf8",
    );
    const dir = mkdtempSync(join(tmpdir(), "gbp-gen-"));
    const out = join(dir, "grapheme-break-data.ts");
    try {
      execFileSync("node", [generator, gbp, emoji, out], { cwd: ROOT });
      execFileSync("bunx", ["prettier", "--write", out], { cwd: ROOT });
      expect(readFileSync(out, "utf8")).toBe(committed);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
