/**
 * Challenger tests for PR #1531 (#1411a): UAX #9 against Unicode 15.1.0
 * BidiTest.txt / BidiCharacterTest.txt (curated official rows, line numbers
 * recorded in packages/text/tests/fixtures/).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  logicalIndicesInVisualOrder,
  resolveParagraphLevels,
} from "../src/bidi.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** Representative scalars whose UCD 15.1.0 bidi class matches the token. */
const CLASS_CHAR: Record<string, string> = {
  L: "A",
  R: "\u05d0",
  AL: "\u0628",
  EN: "1",
  ES: "-",
  ET: "+",
  AN: "\u0660",
  CS: ",",
  NSM: "\u0300",
  BN: "\u200b",
  WS: " ",
  ON: "\u2010",
};

function parseBidiTestSubset(): Array<{
  officialLine: number;
  classes: string[];
  bitset: number;
  levels: string[];
  reorder: number[];
}> {
  const rows = [];
  for (const line of readFileSync(
    join(FIXTURES, "BidiTest-15.1.0-subset.txt"),
    "utf8",
  ).split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [official, data, levels, reorder] = line.split("\t");
    const [input, bits] = data.split(";");
    rows.push({
      officialLine: Number(official),
      classes: input.trim().split(/\s+/),
      bitset: Number.parseInt(bits.trim(), 16),
      levels: levels.trim().split(/\s+/),
      reorder: reorder.trim().split(/\s+/).map(Number),
    });
  }
  return rows;
}

function parseCharacterTests(): Array<{
  officialLine: number;
  text: string;
  paragraphDir: 0 | 1 | 2;
  paraLevel: number;
  levels: string[];
  reorder: number[];
}> {
  const raw = readFileSync(
    join(FIXTURES, "BidiCharacterTest-15.1.0-subset.txt"),
    "utf8",
  ).split("\n");
  const rows = [];
  let officialLine = 0;
  for (const line of raw) {
    if (line.startsWith("# official-line ")) {
      officialLine = Number(line.slice("# official-line ".length));
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    const [cps, dir, para, levels, reorder] = line.split(";");
    rows.push({
      officialLine,
      text: cps
        .trim()
        .split(/\s+/)
        .map((h) => String.fromCodePoint(Number.parseInt(h, 16)))
        .join(""),
      paragraphDir: Number(dir) as 0 | 1 | 2,
      paraLevel: Number(para),
      levels: levels.trim().split(/\s+/),
      reorder: reorder.trim() ? reorder.trim().split(/\s+/).map(Number) : [],
    });
  }
  return rows;
}

function levelsFor(text: string, paragraphDirection: "ltr" | "rtl"): string[] {
  const resolved = resolveParagraphLevels(text, paragraphDirection);
  return [...resolved].map(String);
}

describe("Unicode 15.1.0 BidiTest.txt (class sequences)", () => {
  const rows = parseBidiTestSubset();

  it("loads the curated official subset", () => {
    expect(rows.length).toBeGreaterThan(10);
  });

  it.each(rows)(
    "official BidiTest.txt line $officialLine ($classes)",
    (row) => {
      const missing = row.classes.filter((c) => !CLASS_CHAR[c]);
      expect(missing, `no representative for ${missing.join(",")}`).toEqual([]);
      const text = row.classes.map((c) => CLASS_CHAR[c]).join("");
      const dirs: Array<"ltr" | "rtl"> = [];
      if (row.bitset & 2) dirs.push("ltr");
      if (row.bitset & 4) dirs.push("rtl");
      if (dirs.length === 0 && row.bitset & 1) dirs.push("ltr");
      expect(dirs.length).toBeGreaterThan(0);
      for (const dir of dirs) {
        const gotLevels = levelsFor(text, dir);
        const gotOrder = [
          ...logicalIndicesInVisualOrder(resolveParagraphLevels(text, dir)),
        ];
        expect(
          gotLevels,
          `levels LTR/RTL=${dir} official line ${row.officialLine}`,
        ).toEqual(row.levels);
        expect(
          gotOrder,
          `reorder ${dir} official line ${row.officialLine}`,
        ).toEqual(row.reorder);
      }
    },
  );
});

describe("Unicode 15.1.0 BidiCharacterTest.txt", () => {
  const rows = parseCharacterTests().filter((r) => r.paragraphDir !== 2);

  it.each(rows)(
    "official BidiCharacterTest.txt line $officialLine dir=$paragraphDir",
    (row) => {
      const dir = row.paragraphDir === 1 ? "rtl" : "ltr";
      const resolved = resolveParagraphLevels(row.text, dir);
      const gotLevels = [...resolved].map(String);
      expect(gotLevels, `levels line ${row.officialLine}`).toEqual(row.levels);
      const gotOrder = [...logicalIndicesInVisualOrder(resolved)].filter(
        (_, i) => row.levels[i] !== "x",
      );
      // Official reorder skips X9-removed characters; compare the remaining map.
      const kept = row.levels
        .map((lv, i) => (lv === "x" ? null : i))
        .filter((i): i is number => i !== null);
      const visual = [...logicalIndicesInVisualOrder(resolved)].filter((i) =>
        kept.includes(i),
      );
      expect(visual, `reorder line ${row.officialLine}`).toEqual(row.reorder);
    },
  );
});

describe("named UAX #9 rules (direct strings)", () => {
  it("W2: EN after AL becomes AN (I1 level 2 on an LTR paragraph)", () => {
    const text = "\u06281";
    expect(levelsFor(text, "ltr")).toEqual(["1", "2"]);
  });

  it("W2: a second EN after AL EN still becomes AN", () => {
    const text = "\u062811";
    expect(levelsFor(text, "ltr")).toEqual(["1", "2", "2"]);
  });

  it("W4/W7: CS and ES between EN stay even on LTR", () => {
    expect(levelsFor("1,2", "ltr")).toEqual(["0", "0", "0"]);
    expect(levelsFor("1-2", "ltr")).toEqual(["0", "0", "0"]);
  });

  it("W5: ET adjacent to EN is EN (currency after and before)", () => {
    expect(levelsFor("1+", "ltr")).toEqual(["0", "0"]);
    expect(levelsFor("+1", "ltr")).toEqual(["0", "0"]);
  });

  it("W1: NSM inherits the preceding strong type", () => {
    expect(levelsFor("A\u0300", "ltr")).toEqual(["0", "0"]);
    expect(levelsFor("\u0628\u0300", "ltr")).toEqual(["1", "1"]);
  });

  it("N1: a neutral between two RTL types takes the RTL embedding", () => {
    expect(levelsFor("\u05d0 \u05d1", "ltr")).toEqual(["1", "1", "1"]);
  });

  it("N2: a neutral between L and R stays at the paragraph level", () => {
    expect(levelsFor("A \u05d0", "ltr")[1]).toBe("0");
  });

  it("I1: Arabic-Indic digits (AN) resolve to level 2 in LTR", () => {
    expect(levelsFor("\u0661", "ltr")).toEqual(["2"]);
  });

  it("L1: trailing whitespace on an LTR paragraph resets to paragraph level", () => {
    expect(levelsFor("\u05d0 \u05d0 ", "ltr")).toEqual(["1", "1", "1", "0"]);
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
});
