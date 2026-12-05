/**
 * Challenger tests for PR #1531: every claimed `bidi-classes.ts` range vs
 * Unicode 15.1.0 DerivedBidiClass, uncovered RTL scripts, and the generator.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BIDI_CLASS_OVERRIDES,
  BIDI_CLASS_RANGES,
  type BidiClassCode,
} from "../src/bidi-classes.js";
import { bidiClassOf } from "../src/bidi.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const EXCERPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/DerivedBidiClass-15.1.0-excerpt.txt",
);

const MAP: Record<string, BidiClassCode> = {
  Left_To_Right: "L",
  Right_To_Left: "R",
  European_Number: "EN",
  European_Number_Separator: "ES",
  European_Number_Terminator: "ET",
  Arabic_Number: "AN",
  Common_Number_Separator: "CS",
  Nonspacing_Mark: "NSM",
  Boundary_Neutral: "BN",
  Paragraph_Separator: "B",
  Segment_Separator: "S",
  Whitespace: "WS",
  Other_Neutral: "ON",
  Left_To_Right_Embedding: "LRE",
  Left_To_Right_Override: "LRO",
  Right_To_Left_Embedding: "RLE",
  Right_To_Left_Override: "RLO",
  Pop_Directional_Format: "PDF",
  Left_To_Right_Isolate: "LRI",
  Right_To_Left_Isolate: "RLI",
  First_Strong_Isolate: "FSI",
  Pop_Directional_Isolate: "PDI",
  Arabic_Letter: "AL",
  L: "L",
  R: "R",
  EN: "EN",
  ES: "ES",
  ET: "ET",
  AN: "AN",
  CS: "CS",
  NSM: "NSM",
  BN: "BN",
  B: "B",
  S: "S",
  WS: "WS",
  ON: "ON",
  LRE: "LRE",
  LRO: "LRO",
  RLE: "RLE",
  RLO: "RLO",
  PDF: "PDF",
  LRI: "LRI",
  RLI: "RLI",
  FSI: "FSI",
  PDI: "PDI",
  AL: "AL",
};

function officialClassAt(codePoint: number): BidiClassCode {
  const source = readFileSync(EXCERPT, "utf8");
  let best:
    | { start: number; end: number; cls: BidiClassCode; span: number }
    | undefined;
  let exact: BidiClassCode | undefined;
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    const missing = trimmed.match(
      /^# @missing:\s*([0-9A-Fa-f.]+)\.\.([0-9A-Fa-f.]+);\s*(.+)$/,
    );
    if (missing) {
      const cls = MAP[missing[3].trim()];
      const start = Number.parseInt(missing[1], 16);
      const end = Number.parseInt(missing[2], 16);
      if (!cls || codePoint < start || codePoint > end) continue;
      const span = end - start;
      if (!best || span < best.span) best = { start, end, cls, span };
      continue;
    }
    if (!trimmed || trimmed.startsWith("#")) continue;
    const def = trimmed.match(
      /^([0-9A-Fa-f.]+)\.\.([0-9A-Fa-f.]+)\s*;\s*(.+?)(\s*#.*)?$/,
    );
    if (def) {
      const cls = MAP[def[3].trim()];
      const start = Number.parseInt(def[1], 16);
      const end = Number.parseInt(def[2], 16);
      if (!cls || codePoint < start || codePoint > end) continue;
      const span = end - start;
      if (!best || span < best.span) best = { start, end, cls, span };
      continue;
    }
    const single = trimmed.match(/^([0-9A-Fa-f.]+)\s*;\s*(.+?)(\s*#.*)?$/);
    if (single) {
      const cp = Number.parseInt(single[1], 16);
      const cls = MAP[single[2].trim()];
      if (cp === codePoint && cls) exact = cls;
    }
  }
  return exact ?? best?.cls ?? "L";
}

describe("bidi-classes.ts vs Unicode 15.1.0 DerivedBidiClass", () => {
  it("classifies every code point in a claimed range as the UCD class", () => {
    const defects: string[] = [];
    for (const range of BIDI_CLASS_RANGES) {
      for (let cp = range.start; cp <= range.end; cp += 1) {
        const got = bidiClassOf(cp);
        const want = officialClassAt(cp);
        if (got !== want) {
          defects.push(
            `U+${cp.toString(16).toUpperCase()} claimed-range ${range.cls} lookup=${got} ucd=${want}`,
          );
        }
      }
    }
    for (const [cp, cls] of BIDI_CLASS_OVERRIDES) {
      const want = officialClassAt(cp);
      const got = bidiClassOf(cp);
      if (got !== want) {
        defects.push(
          `override U+${cp.toString(16).toUpperCase()} table=${cls} lookup=${got} ucd=${want}`,
        );
      }
    }
    expect(defects.slice(0, 40), defects.slice(0, 8).join("\n")).toEqual([]);
  });

  it("does not silently treat uncovered RTL scripts as L", () => {
    // Syriac LETTER ALAPH, Thaana HAA, NKo A — UCD 15.1.0 is AL / R / R.
    expect(officialClassAt(0x0710)).toBe("AL");
    expect(officialClassAt(0x0780)).toBe("R");
    expect(officialClassAt(0x07ca)).toBe("R");
    expect(bidiClassOf(0x0710)).toBe("AL");
    expect(bidiClassOf(0x0780)).toBe("R");
    expect(bidiClassOf(0x07ca)).toBe("R");
  });

  it("documents an honest default rather than claiming L for those scripts", () => {
    const src = readFileSync(
      join(ROOT, "packages/text/src/bidi-classes.ts"),
      "utf8",
    );
    const lookup = readFileSync(
      join(ROOT, "packages/text/src/bidi.ts"),
      "utf8",
    );
    expect(src).toMatch(/Gaps default to `L`/);
    expect(lookup).toMatch(/best\?\.cls \?\? "L"/);
    // A documented L default is still a defect for RTL scripts the table omits.
    expect(bidiClassOf(0x0710), "Syriac must not fall through to L").not.toBe(
      "L",
    );
  });

  it("does not reproduce the committed compact table from the generator", () => {
    const generator = readFileSync(
      join(ROOT, "tools/generate-bidi-classes.mjs"),
      "utf8",
    );
    expect(generator).toMatch(/bidi-classes\.full\.ts/);
    expect(generator).not.toMatch(/bidi-classes\.ts"/);
    const committed = readFileSync(
      join(ROOT, "packages/text/src/bidi-classes.ts"),
      "utf8",
    );
    expect(committed).not.toMatch(
      /Generated by `node tools\/generate-bidi-classes\.mjs`/,
    );
  });
});
