/**
 * Challenger tests for PR #1531 (#1411a): full Unicode 15.1.0 UAX #9
 * BidiTest.txt / BidiCharacterTest.txt (gzipped official files).
 */
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  logicalIndicesInVisualOrder,
  resolveParagraphLevels,
} from "../src/bidi.js";
import { bidiClassOf } from "../src/bidi-class-lookup.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** One BMP scalar whose UCD 15.1.0 bidi class is the BidiTest token. */
const CLASS_CHAR: Record<string, string> = {
  L: "A",
  R: "\u05d0",
  AL: "\u0628",
  EN: "1",
  ES: "-",
  ET: "$",
  AN: "\u0660",
  CS: ",",
  NSM: "\u0300",
  BN: "\u200b",
  B: "\u2029",
  S: "\t",
  WS: " ",
  ON: "\u2010",
  LRE: "\u202A",
  LRO: "\u202D",
  RLE: "\u202B",
  RLO: "\u202E",
  PDF: "\u202C",
  LRI: "\u2066",
  RLI: "\u2067",
  FSI: "\u2068",
  PDI: "\u2069",
};

const X9 = new Set(["RLE", "LRE", "RLO", "LRO", "PDF", "BN"]);

function readGzipUtf8(name: string): string {
  return gunzipSync(readFileSync(join(FIXTURES, name))).toString("utf8");
}

function levelsFor(
  text: string,
  paragraphDirection: "ltr" | "rtl" | "auto",
): Uint8Array {
  return resolveParagraphLevels(text, paragraphDirection);
}

function compareCase(
  text: string,
  dir: "ltr" | "rtl" | "auto",
  expectedLevels: string[],
  expectedReorder: number[],
): string | null {
  const levels = levelsFor(text, dir);
  const got: string[] = [];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0;
    const cls = bidiClassOf(cp);
    const width = cp > 0xffff ? 2 : 1;
    got.push(X9.has(cls) ? "x" : String(levels[i]));
    i += width;
  }
  if (got.length !== expectedLevels.length) {
    return `len got=${got.length} want=${expectedLevels.length}`;
  }
  for (let i = 0; i < got.length; i += 1) {
    if (got[i] !== expectedLevels[i]) {
      return `levels got=${got.join(" ")} want=${expectedLevels.join(" ")}`;
    }
  }
  const kept = expectedLevels
    .map((lv, i) => (lv === "x" ? null : i))
    .filter((i): i is number => i !== null);
  const visual = [...logicalIndicesInVisualOrder(levels)].filter((i) =>
    kept.includes(i),
  );
  if (
    visual.length !== expectedReorder.length ||
    visual.some((v, i) => v !== expectedReorder[i])
  ) {
    return `reorder got=${visual.join(" ")} want=${expectedReorder.join(" ")}`;
  }
  return null;
}

describe("Unicode 15.1.0 BidiTest.txt (full official file)", () => {
  it("passes every data line for every paragraph direction in the bitset", () => {
    const t0 = performance.now();
    const source = readGzipUtf8("BidiTest-15.1.0.txt.gz");
    let expectedLevels: string[] = [];
    let expectedReorder: number[] = [];
    let cases = 0;
    let dirs = 0;
    const failures: string[] = [];
    for (const line of source.split("\n")) {
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("@Levels:")) {
        expectedLevels = line.slice("@Levels:".length).trim().split(/\s+/);
        continue;
      }
      if (line.startsWith("@Reorder:")) {
        const rest = line.slice("@Reorder:".length).trim();
        expectedReorder = rest ? rest.split(/\s+/).map(Number) : [];
        continue;
      }
      if (line.startsWith("@")) continue;
      const semi = line.indexOf(";");
      if (semi < 0) continue;
      const classes = line.slice(0, semi).trim().split(/\s+/);
      const bitset = Number.parseInt(line.slice(semi + 1).trim(), 16);
      const missing = classes.filter((c) => !CLASS_CHAR[c]);
      if (missing.length) {
        failures.push(`no representative for ${missing.join(",")}`);
        continue;
      }
      const text = classes.map((c) => CLASS_CHAR[c]).join("");
      cases += 1;
      for (const [bit, dir] of [
        [1, "auto"],
        [2, "ltr"],
        [4, "rtl"],
      ] as const) {
        if (!(bitset & bit)) continue;
        dirs += 1;
        const err = compareCase(text, dir, expectedLevels, expectedReorder);
        if (err) {
          failures.push(`${classes.join(" ")} dir=${dir} ${err}`);
          if (failures.length >= 12) break;
        }
      }
      if (failures.length >= 12) break;
    }
    const ms = performance.now() - t0;
    expect(failures, failures.slice(0, 8).join("\n")).toEqual([]);
    expect(cases).toBe(490846);
    expect(dirs).toBe(770241);
    expect(
      ms,
      `full BidiTest.txt should finish in one package test`,
    ).toBeLessThan(60_000);
  }, 60_000);
});

describe("Unicode 15.1.0 BidiCharacterTest.txt (full official file)", () => {
  it("passes every line for LTR, RTL, and auto paragraph directions", () => {
    const t0 = performance.now();
    const source = readGzipUtf8("BidiCharacterTest-15.1.0.txt.gz");
    let cases = 0;
    const failures: string[] = [];
    for (const line of source.split("\n")) {
      if (!line || line.startsWith("#")) continue;
      const parts = line.split(";");
      if (parts.length < 5) continue;
      const cps = parts[0]
        .trim()
        .split(/\s+/)
        .map((h) => Number.parseInt(h, 16));
      const paraDir = Number(parts[1]);
      const expectedLevels = parts[3].trim().split(/\s+/);
      const reorderPart = parts[4].trim();
      const expectedReorder = reorderPart
        ? reorderPart.split(/\s+/).map(Number)
        : [];
      const text = cps.map((cp) => String.fromCodePoint(cp)).join("");
      const dir: "ltr" | "rtl" | "auto" =
        paraDir === 1 ? "rtl" : paraDir === 2 ? "auto" : "ltr";
      cases += 1;
      const err = compareCase(text, dir, expectedLevels, expectedReorder);
      if (err) {
        failures.push(
          `${cps.map((c) => c.toString(16)).join(" ")} dir=${dir} ${err}`,
        );
        if (failures.length >= 12) break;
      }
    }
    const ms = performance.now() - t0;
    expect(failures, failures.slice(0, 8).join("\n")).toEqual([]);
    expect(cases).toBe(91707);
    expect(ms).toBeLessThan(60_000);
  }, 60_000);
});

describe("named UAX #9 rules (direct strings)", () => {
  const asStrings = (text: string, dir: "ltr" | "rtl" | "auto") =>
    [...levelsFor(text, dir)].map(String);

  it("W2: EN after AL becomes AN (I1 level 2 on an LTR paragraph)", () => {
    expect(asStrings("\u06281", "ltr")).toEqual(["1", "2"]);
  });

  it("W2: a second EN after AL EN still becomes AN", () => {
    expect(asStrings("\u062811", "ltr")).toEqual(["1", "2", "2"]);
  });

  it("W4/W7: CS and ES between EN stay even on LTR", () => {
    expect(asStrings("1,2", "ltr")).toEqual(["0", "0", "0"]);
    expect(asStrings("1-2", "ltr")).toEqual(["0", "0", "0"]);
  });

  it("W5: ET adjacent to EN is EN (currency after and before)", () => {
    expect(asStrings("1$", "ltr")).toEqual(["0", "0"]);
    expect(asStrings("$1", "ltr")).toEqual(["0", "0"]);
    expect(asStrings("1$", "rtl")).toEqual(["2", "2"]);
  });

  it("W1: NSM inherits the preceding strong type", () => {
    expect(asStrings("A\u0300", "ltr")).toEqual(["0", "0"]);
    expect(asStrings("\u0628\u0300", "ltr")).toEqual(["1", "1"]);
  });

  it("N1: a neutral between two RTL types takes the RTL embedding", () => {
    expect(asStrings("\u05d0 \u05d1", "ltr")).toEqual(["1", "1", "1"]);
  });

  it("N2: a neutral between L and R stays at the paragraph level", () => {
    expect(asStrings("A \u05d0", "ltr")[1]).toBe("0");
  });

  it("I1: Arabic-Indic digits (AN) resolve to level 2 in LTR", () => {
    expect(asStrings("\u0661", "ltr")).toEqual(["2"]);
  });

  it("I1: EN after R on an even paragraph embedding is level 2", () => {
    expect(asStrings("\u05d01", "ltr")).toEqual(["1", "2"]);
  });

  it("W2: ET beside EN after AL stays at the Arabic embedding (not EN)", () => {
    expect(asStrings("\u0628$1", "ltr")).toEqual(["1", "1", "2"]);
  });

  it("L1: trailing whitespace on an LTR paragraph resets to paragraph level", () => {
    expect(asStrings("\u05d0 \u05d0 ", "ltr")).toEqual(["1", "1", "1", "0"]);
  });

  it("L2: two RTL letters reverse in visual order", () => {
    const text = "\u05d0\u05d1";
    const levels = resolveParagraphLevels(text, "ltr");
    expect([...logicalIndicesInVisualOrder(levels)]).toEqual([1, 0]);
  });

  it("Hebrew + Latin + Arabic with a space (LTR paragraph)", () => {
    const text = "Hi \u05d0 \u0628";
    const levels = resolveParagraphLevels(text, "ltr");
    expect(levels.length).toBe(text.length);
    expect(levels[0]).toBe(0);
    expect(levels[3] & 1).toBe(1);
    expect(levels[5] & 1).toBe(1);
  });

  it("auto paragraph direction follows P2/P3 (first strong R → RTL)", () => {
    expect(Number(asStrings("\u05d0A", "auto")[0]) & 1).toBe(1);
    expect(asStrings("A\u05d0", "auto")[0]).toBe("0");
  });
});
