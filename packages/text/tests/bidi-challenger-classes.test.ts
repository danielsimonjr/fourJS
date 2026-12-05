/**
 * Challenger tests for PR #1531: every claimed `bidi-classes.ts` range vs
 * Unicode 15.1.0 DerivedBidiClass, uncovered RTL scripts, and the generator.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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

const FULL_UCD = join(
  ROOT,
  "packages/text/tests/fixtures/DerivedBidiClass-15.1.0.txt",
);

function buildOfficialLookup(
  sourcePath: string,
): (cp: number) => BidiClassCode {
  const source = readFileSync(sourcePath, "utf8");
  let best:
    | { start: number; end: number; cls: BidiClassCode; span: number }
    | undefined;
  const exact = new Map<number, BidiClassCode>();
  const ranges: {
    start: number;
    end: number;
    cls: BidiClassCode;
    span: number;
  }[] = [];
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    const missing = trimmed.match(
      /^# @missing:\s*([0-9A-Fa-f.]+)\.\.([0-9A-Fa-f.]+);\s*(.+)$/,
    );
    if (missing) {
      const cls = MAP[missing[3].trim()];
      const start = Number.parseInt(missing[1], 16);
      const end = Number.parseInt(missing[2], 16);
      if (cls) ranges.push({ start, end, cls, span: end - start });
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
      if (cls) ranges.push({ start, end, cls, span: end - start });
      continue;
    }
    const single = trimmed.match(/^([0-9A-Fa-f.]+)\s*;\s*(.+?)(\s*#.*)?$/);
    if (single) {
      const cp = Number.parseInt(single[1], 16);
      const cls = MAP[single[2].trim()];
      if (cls) exact.set(cp, cls);
    }
  }
  return (codePoint: number): BidiClassCode => {
    const hit = exact.get(codePoint);
    if (hit) return hit;
    best = undefined;
    for (const range of ranges) {
      if (codePoint < range.start || codePoint > range.end) continue;
      if (!best || range.span < best.span) best = range;
    }
    return best?.cls ?? "L";
  };
}

const officialFromExcerpt = buildOfficialLookup(EXCERPT);
const officialFromFull = existsSync(FULL_UCD)
  ? buildOfficialLookup(FULL_UCD)
  : officialFromExcerpt;

function officialClassAt(codePoint: number): BidiClassCode {
  return officialFromFull(codePoint);
}

const CLASS_ORDER = [
  "L",
  "R",
  "EN",
  "ES",
  "ET",
  "AN",
  "CS",
  "NSM",
  "BN",
  "B",
  "S",
  "WS",
  "ON",
  "LRE",
  "LRO",
  "RLE",
  "RLO",
  "PDF",
  "LRI",
  "RLI",
  "FSI",
  "PDI",
  "AL",
] as const satisfies readonly BidiClassCode[];

const CLASS_TO_INDEX = new Map<BidiClassCode, number>(
  CLASS_ORDER.map((cls, index) => [cls, index]),
);

/** Broad ranges first, then narrow, then exact singletons (narrowest wins). */
function materializeTable(
  ranges: readonly { start: number; end: number; cls: BidiClassCode }[],
  exact: ReadonlyMap<number, BidiClassCode>,
  defaultCls: BidiClassCode,
): Uint8Array {
  const out = new Uint8Array(0x110000);
  const fill = CLASS_TO_INDEX.get(defaultCls) ?? 0;
  out.fill(fill);
  const bySpan = [...ranges].sort(
    (a, b) => b.end - b.start - (a.end - a.start),
  );
  for (const range of bySpan) {
    const idx = CLASS_TO_INDEX.get(range.cls);
    if (idx === undefined) continue;
    for (let cp = range.start; cp <= range.end; cp += 1) {
      out[cp] = idx;
    }
  }
  for (const [cp, cls] of exact) {
    const idx = CLASS_TO_INDEX.get(cls);
    if (idx !== undefined) out[cp] = idx;
  }
  return out;
}

function parseUcdForMaterialize(sourcePath: string): {
  ranges: { start: number; end: number; cls: BidiClassCode }[];
  exact: Map<number, BidiClassCode>;
} {
  const source = readFileSync(sourcePath, "utf8");
  const exact = new Map<number, BidiClassCode>();
  const ranges: { start: number; end: number; cls: BidiClassCode }[] = [];
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    const missing = trimmed.match(
      /^# @missing:\s*([0-9A-Fa-f.]+)\.\.([0-9A-Fa-f.]+);\s*(.+)$/,
    );
    if (missing) {
      const cls = MAP[missing[3].trim()];
      const start = Number.parseInt(missing[1], 16);
      const end = Number.parseInt(missing[2], 16);
      if (cls && !(start === 0 && end === 0x10ffff)) {
        ranges.push({ start, end, cls });
      }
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
      if (cls) ranges.push({ start, end, cls });
      continue;
    }
    const single = trimmed.match(/^([0-9A-Fa-f.]+)\s*;\s*(.+?)(\s*#.*)?$/);
    if (single) {
      const cp = Number.parseInt(single[1], 16);
      const cls = MAP[single[2].trim()];
      if (cls) exact.set(cp, cls);
    }
  }
  return { ranges, exact };
}

const ucdPath = existsSync(FULL_UCD) ? FULL_UCD : EXCERPT;
const ucdMaterial = parseUcdForMaterialize(ucdPath);
const officialTable = materializeTable(
  ucdMaterial.ranges,
  ucdMaterial.exact,
  "L",
);
const committedTable = materializeTable(
  BIDI_CLASS_RANGES,
  BIDI_CLASS_OVERRIDES,
  "L",
);

describe("bidi-classes.ts vs Unicode 15.1.0 DerivedBidiClass", () => {
  it("keeps committed ranges sorted and non-overlapping for binary search", () => {
    for (let i = 0; i < BIDI_CLASS_RANGES.length; i += 1) {
      const range = BIDI_CLASS_RANGES[i];
      expect(range.start).toBeLessThanOrEqual(range.end);
      if (i === 0) continue;
      expect(range.start).toBeGreaterThan(BIDI_CLASS_RANGES[i - 1].end);
    }
  });

  it("classifies every code point in a claimed range as the UCD class", () => {
    const defects: string[] = [];
    for (let cp = 0; cp < 0x110000; cp += 1) {
      const got = committedTable[cp];
      const want = officialTable[cp];
      if (got === want) continue;
      const gotCls = CLASS_ORDER[got] ?? "?";
      const wantCls = CLASS_ORDER[want] ?? "?";
      defects.push(
        `U+${cp.toString(16).toUpperCase()} lookup=${gotCls} ucd=${wantCls}`,
      );
      if (defects.length >= 40) break;
    }
    // Spot-check the live lookup matches the materialized table.
    const syriacIdx = committedTable[0x0710];
    expect(bidiClassOf(0x0710)).toBe(CLASS_ORDER[syriacIdx] ?? "?");
    expect(defects, defects.slice(0, 8).join("\n")).toEqual([]);
  });

  it("does not silently treat uncovered RTL scripts as L", () => {
    // Syriac ALAPH (AL), Thaana HAA (@missing 0600..07BF → AL), NKo A (R).
    expect(officialClassAt(0x0710)).toBe("AL");
    expect(officialClassAt(0x0780)).toBe("AL");
    expect(officialClassAt(0x07ca)).toBe("R");
    expect(bidiClassOf(0x0710)).toBe("AL");
    expect(bidiClassOf(0x0780)).toBe("AL");
    expect(bidiClassOf(0x07ca)).toBe("R");
  });

  it("documents an honest default rather than claiming L for uncovered points", () => {
    const lookup = readFileSync(
      join(ROOT, "packages/text/src/bidi-class-lookup.ts"),
      "utf8",
    );
    expect(lookup).toMatch(/return "L"/);
    expect(lookup).toMatch(/\(lo \+ hi\) >> 1/);
    expect(bidiClassOf(0x0710), "Syriac must not fall through to L").not.toBe(
      "L",
    );
  });

  it("reproduces the committed table from the generator byte-for-byte", () => {
    const generator = join(ROOT, "tools/generate-bidi-classes.mjs");
    const source = existsSync("/tmp/DerivedBidiClass.txt")
      ? "/tmp/DerivedBidiClass.txt"
      : join(ROOT, "packages/text/tests/fixtures/DerivedBidiClass-15.1.0.txt");
    const committed = readFileSync(
      join(ROOT, "packages/text/src/bidi-classes.ts"),
      "utf8",
    );
    expect(readFileSync(generator, "utf8")).toMatch(/bidi-classes\.ts/);
    const dir = mkdtempSync(join(tmpdir(), "bidi-gen-"));
    const out = join(dir, "bidi-classes.ts");
    try {
      execFileSync("node", [generator, source, out], { cwd: ROOT });
      execFileSync("bunx", ["prettier", "--write", out], { cwd: ROOT });
      expect(readFileSync(out, "utf8")).toBe(committed);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
