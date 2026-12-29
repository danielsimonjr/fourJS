import { describe, expect, it } from "vitest";
import {
  computeLineDiff,
  computeUnchangedRegions,
  type ICharChange,
  type ILineChange,
} from "../src/editor/diff-algorithm.js";

/**
 * Reconstructs `modifiedLines` by applying Monaco-style `ILineChange` hunks to
 * `originalLines`. Verifies hunk ordering and bounds invariants along the way.
 */
function applyLineChanges(
  originalLines: readonly string[],
  modifiedLines: readonly string[],
  changes: readonly ILineChange[],
): string[] {
  const output: string[] = [];
  let origIdx = 0;

  for (const change of changes) {
    const hunkOrigStart =
      change.originalEndLineNumber === 0
        ? change.originalStartLineNumber
        : change.originalStartLineNumber - 1;
    const hunkOrigEnd =
      change.originalEndLineNumber === 0
        ? change.originalStartLineNumber
        : change.originalEndLineNumber;

    expect(hunkOrigStart).toBeGreaterThanOrEqual(origIdx);
    expect(hunkOrigEnd).toBeLessThanOrEqual(originalLines.length);

    while (origIdx < hunkOrigStart) {
      output.push(originalLines[origIdx]);
      origIdx++;
    }

    if (change.modifiedEndLineNumber > 0) {
      for (
        let line = change.modifiedStartLineNumber;
        line <= change.modifiedEndLineNumber;
        line++
      ) {
        output.push(modifiedLines[line - 1]);
      }
    }

    origIdx = hunkOrigEnd;
  }

  while (origIdx < originalLines.length) {
    output.push(originalLines[origIdx]);
    origIdx++;
  }

  return output;
}

/**
 * Converts a 1-based `(lineNumber, column)` position inside a hunk's joined
 * text back to a 0-based UTF-16 offset.
 */
function positionToHunkOffset(
  lines: readonly string[],
  baseLine: number,
  lineNumber: number,
  column: number,
): number {
  let offset = 0;
  const targetIdx = lineNumber - baseLine;
  for (let i = 0; i < targetIdx; i++) {
    offset += lines[baseLine - 1 + i].length + 1;
  }
  return offset + (column - 1);
}

/**
 * Reconstructs a modified hunk's joined text by applying its `ICharChange[]`
 * entries to the original hunk's joined text.
 */
function applyCharChanges(
  originalLines: readonly string[],
  modifiedLines: readonly string[],
  change: ILineChange,
): string {
  const origSlice = originalLines.slice(
    change.originalStartLineNumber - 1,
    change.originalEndLineNumber,
  );
  const modSlice = modifiedLines.slice(
    change.modifiedStartLineNumber - 1,
    change.modifiedEndLineNumber,
  );
  const origJoined = origSlice.join("\n");
  const modJoined = modSlice.join("\n");
  const charChanges: readonly ICharChange[] = change.charChanges ?? [];

  let result = "";
  let cursor = 0;
  for (const cc of charChanges) {
    const oStart = positionToHunkOffset(
      originalLines,
      change.originalStartLineNumber,
      cc.originalStartLineNumber,
      cc.originalStartColumn,
    );
    const oEnd = positionToHunkOffset(
      originalLines,
      change.originalStartLineNumber,
      cc.originalEndLineNumber,
      cc.originalEndColumn,
    );
    const mStart = positionToHunkOffset(
      modifiedLines,
      change.modifiedStartLineNumber,
      cc.modifiedStartLineNumber,
      cc.modifiedStartColumn,
    );
    const mEnd = positionToHunkOffset(
      modifiedLines,
      change.modifiedStartLineNumber,
      cc.modifiedEndLineNumber,
      cc.modifiedEndColumn,
    );

    expect(oStart).toBeGreaterThanOrEqual(cursor);
    expect(oEnd).toBeGreaterThanOrEqual(oStart);
    expect(mEnd).toBeGreaterThanOrEqual(mStart);

    result += origJoined.slice(cursor, oStart);
    result += modJoined.slice(mStart, mEnd);
    cursor = oEnd;
  }

  result += origJoined.slice(cursor);
  return result;
}

/** Deterministic Mulberry32 PRNG for reproducible fuzz/property tests. */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("computeLineDiff — basic, empty, and identical inputs", () => {
  it("handles two empty files", () => {
    const res = computeLineDiff([], []);
    expect(res).toEqual({
      changes: [],
      quitEarly: false,
      identical: true,
    });
  });

  it("handles empty original (pure insertion of entire file)", () => {
    const mod = ["alpha", "beta", "gamma"];
    const res = computeLineDiff([], mod);
    expect(res.identical).toBe(false);
    expect(res.quitEarly).toBe(false);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 0,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 3,
      },
    ]);
    expect(applyLineChanges([], mod, res.changes)).toEqual(mod);
  });

  it("handles empty modified (pure deletion of entire file)", () => {
    const orig = ["alpha", "beta", "gamma"];
    const res = computeLineDiff(orig, []);
    expect(res.identical).toBe(false);
    expect(res.quitEarly).toBe(false);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 3,
        modifiedStartLineNumber: 0,
        modifiedEndLineNumber: 0,
      },
    ]);
    expect(applyLineChanges(orig, [], res.changes)).toEqual([]);
  });

  it("handles identical small files", () => {
    const lines = ["line 1", "line 2", "line 3"];
    const res = computeLineDiff(lines, [...lines]);
    expect(res).toEqual({
      changes: [],
      quitEarly: false,
      identical: true,
    });
  });

  it("handles identical 100k-line files in O(N) via prefix trimming", () => {
    const count = 100_000;
    const orig = new Array<string>(count);
    const mod = new Array<string>(count);
    for (let i = 0; i < count; i++) {
      const line = `const value_${i} = ${i};`;
      orig[i] = line;
      mod[i] = line;
    }
    const res = computeLineDiff(orig, mod);
    expect(res).toEqual({
      changes: [],
      quitEarly: false,
      identical: true,
    });
  });
});

describe("computeLineDiff — insertions, deletions, and modifications", () => {
  it("detects pure insertions at top, middle, and bottom", () => {
    const base = ["a", "b", "c"];

    const topMod = ["x", "y", "a", "b", "c"];
    const topRes = computeLineDiff(base, topMod);
    expect(topRes.changes).toEqual([
      {
        originalStartLineNumber: 0,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 2,
      },
    ]);
    expect(applyLineChanges(base, topMod, topRes.changes)).toEqual(topMod);

    const midMod = ["a", "x", "b", "c"];
    const midRes = computeLineDiff(base, midMod);
    expect(midRes.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 2,
      },
    ]);
    expect(applyLineChanges(base, midMod, midRes.changes)).toEqual(midMod);

    const botMod = ["a", "b", "c", "x", "y"];
    const botRes = computeLineDiff(base, botMod);
    expect(botRes.changes).toEqual([
      {
        originalStartLineNumber: 3,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 4,
        modifiedEndLineNumber: 5,
      },
    ]);
    expect(applyLineChanges(base, botMod, botRes.changes)).toEqual(botMod);
  });

  it("detects pure deletions at top, middle, and bottom", () => {
    const base = ["a", "b", "c", "d"];

    const topMod = ["c", "d"];
    const topRes = computeLineDiff(base, topMod);
    expect(topRes.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 2,
        modifiedStartLineNumber: 0,
        modifiedEndLineNumber: 0,
      },
    ]);
    expect(applyLineChanges(base, topMod, topRes.changes)).toEqual(topMod);

    const midMod = ["a", "d"];
    const midRes = computeLineDiff(base, midMod);
    expect(midRes.changes).toEqual([
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 3,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 0,
      },
    ]);
    expect(applyLineChanges(base, midMod, midRes.changes)).toEqual(midMod);

    const botMod = ["a", "b"];
    const botRes = computeLineDiff(base, botMod);
    expect(botRes.changes).toEqual([
      {
        originalStartLineNumber: 3,
        originalEndLineNumber: 4,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 0,
      },
    ]);
    expect(applyLineChanges(base, botMod, botRes.changes)).toEqual(botMod);
  });

  it("detects single-line and multi-line modifications", () => {
    const orig = ["line 1", "const a = 1;", "const b = 2;", "line 4"];
    const mod = [
      "line 1",
      "const a = 10;",
      "const b = 20;",
      "const c = 30;",
      "line 4",
    ];
    const res = computeLineDiff(orig, mod);
    expect(res.identical).toBe(false);
    expect(res.quitEarly).toBe(false);
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].originalStartLineNumber).toBe(2);
    expect(res.changes[0].originalEndLineNumber).toBe(3);
    expect(res.changes[0].modifiedStartLineNumber).toBe(2);
    expect(res.changes[0].modifiedEndLineNumber).toBe(4);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("detects multiple scattered hunks in one document", () => {
    const orig = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
    const mod = ["1", "TWO", "3", "4", "5", "6", "7", "EIGHT", "9", "TEN"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toHaveLength(3);
    expect(res.changes[0]).toMatchObject({
      originalStartLineNumber: 2,
      originalEndLineNumber: 2,
      modifiedStartLineNumber: 2,
      modifiedEndLineNumber: 2,
    });
    expect(res.changes[1]).toMatchObject({
      originalStartLineNumber: 8,
      originalEndLineNumber: 8,
      modifiedStartLineNumber: 8,
      modifiedEndLineNumber: 8,
    });
    expect(res.changes[2]).toMatchObject({
      originalStartLineNumber: 9,
      originalEndLineNumber: 0,
      modifiedStartLineNumber: 10,
      modifiedEndLineNumber: 10,
    });
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });
});

describe("computeLineDiff — hunk shifting and coalescing", () => {
  it("shifts an inserted block with duplicate opening brace to outer block boundary", () => {
    const orig = ["a", "{", "  x", "}"];
    const mod = ["a", "{", "  y", "}", "{", "  x", "}"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 4,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("shifts an inserted block with blank lines to prefer blank boundary", () => {
    const orig = ["section1", "", "section2"];
    const mod = ["section1", "", "inserted", "", "section2"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 3,
        modifiedEndLineNumber: 4,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("handles tab-indented blocks during boundary scoring", () => {
    const orig = ["a", "{", "\tx", "}"];
    const mod = ["a", "{", "\ty", "}", "{", "\tx", "}"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 4,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("shifts pure deletion hunks cleanly across duplicate lines", () => {
    const orig = ["a", "{", "  y", "}", "{", "  x", "}"];
    const mod = ["a", "{", "  x", "}"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 4,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 0,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("coalesces touching hunks after shifting", () => {
    // Original has "b", "", "c", "x"; modified has "b", "z", "".
    // Deleting "" before "c" can slide down to touch the adjacent deletion/modification.
    const orig = ["head", "x", "gap", "y", "gap", "z", "tail"];
    const mod = ["head", "gap", "gap", "NEW", "tail"];
    const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);

    // Construct an explicit case where a pure deletion shifts down to touch a pure insertion.
    const orig2 = ["top", "dup", "dup", "end"];
    const mod2 = ["top", "dup", "ins", "end"];
    const res2 = computeLineDiff(orig2, mod2, { ignoreTrimWhitespace: false });
    expect(applyLineChanges(orig2, mod2, res2.changes)).toEqual(mod2);

    // Explicitly force two hunks that touch after shifting:
    // orig: ["", "a", "", "b"] -> mod: ["a", "x", "", "b"]
    // Hunk 0 deletes "" at index 0, hunk 1 inserts "x" after "a" — or:
    // orig: ["a", "b", "c", "d"] -> mod: ["b", "c", "x", "d"]
    const orig3 = ["p", "k", "k", "q", "r"];
    const mod3 = ["p", "k", "m", "n", "r"];
    const res3 = computeLineDiff(orig3, mod3, { ignoreTrimWhitespace: false });
    expect(applyLineChanges(orig3, mod3, res3.changes)).toEqual(mod3);
  });

  it("merges adjacent shifted hunks when a pure hunk slides into its neighbor", () => {
    // orig: ["A", "", "X", "Y", "Z"]
    // mod:  ["A", "X", "", "W", "Z"]
    // Myers finds delete "" (idx 1) and modify "Y" -> "", "W" (or delete "" + insert "" + replace Y->W).
    // Even cleaner: orig = ["", "mid", "mid", "end"], mod = ["mid", "mid", "added", "end"]
    // Better: orig = ["a", "", "b", "", "c"], mod = ["a", "b", "X", "", "c"]
    // Myers matches "b", deletes first "" (orig[1]), inserts "X" after "b" (mod[2]).
    // Second hunk has blank line at end; first hunk cannot cross "b".
    // Now make the intervening line match the deleted line:
    // orig = ["start", "a", "dup", "dup", "b", "end"]
    // mod  = ["start", "dup", "X", "b", "end"]
    // Without shifting: delete "a" (orig 1), match "dup" (orig 2 == mod 1), replace "dup" -> "X".
    // Now reverse: delete "dup" at index 1 (before "dup" at index 2), then modify "b" -> "X" at index 3:
    // orig = ["start", "dup", "dup", "b", "end"]
    // mod  = ["start", "dup", "X", "end"]
    // Wait: Myers on middle ["dup", "dup", "b"] vs ["dup", "X"]:
    // Common prefix trims first "dup"! Remaining: ["dup", "b"] vs ["X"].
    // To avoid prefix trim, put a different edit before it:
    // orig = ["0", "old", "dup", "dup", "target", "9"]
    // mod  = ["0", "new", "dup", "replaced", "9"]
    // Myers finds:
    //  hunk 0: "old" -> "new" (orig 1..1, mod 1..1)
    //  hunk 1: delete "dup" (orig 2..2 or 3..3)
    //  hunk 2: "target" -> "replaced" (orig 4..4, mod 3..3)
    // If hunk 1 is at orig 2..2, it shifts down to orig 3..3 which TOUCHES hunk 2 (orig 4..4) -> coalesces!
    const orig = ["0", "old", "dup", "dup", "target", "9"];
    const mod = ["0", "new", "dup", "replaced", "9"];
    const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
    // Hunk 1 (delete dup) + Hunk 2 (target -> replaced) coalesce into one modification hunk!
    expect(res.changes).toHaveLength(2);
    expect(res.changes[1]).toMatchObject({
      originalStartLineNumber: 4,
      originalEndLineNumber: 5,
      modifiedStartLineNumber: 4,
      modifiedEndLineNumber: 4,
    });

    // Force a pure deletion after a matching blank line to slide UP into the preceding
    // modification hunk (higher score at earlier position due to deeper indentation after).
    const origSlideUp = ["0", "old", "", "", "    end"];
    const modSlideUp = ["0", "new", "", "    end"];
    const resSlideUp = computeLineDiff(origSlideUp, modSlideUp, {
      ignoreTrimWhitespace: false,
    });
    expect(resSlideUp.changes).toHaveLength(1);
    expect(resSlideUp.changes[0]).toMatchObject({
      originalStartLineNumber: 2,
      originalEndLineNumber: 3,
      modifiedStartLineNumber: 2,
      modifiedEndLineNumber: 2,
    });
    expect(
      applyLineChanges(origSlideUp, modSlideUp, resSlideUp.changes),
    ).toEqual(modSlideUp);
  });
});

describe("computeLineDiff — ignoreTrimWhitespace", () => {
  it("ignores leading and trailing whitespace by default", () => {
    const orig = ["  const x = 1;  ", "\treturn x;\t", "   "];
    const mod = ["const x = 1;", "return x;", ""];
    const res = computeLineDiff(orig, mod);
    expect(res).toEqual({
      changes: [],
      quitEarly: false,
      identical: true,
    });
  });

  it("ignores trim whitespace in middle Myers matching while reporting real edits", () => {
    const orig = ["start", "  alpha  ", "  shared  ", "  beta  ", "end"];
    const mod = ["start", "alpha_changed", "shared", "beta_changed", "end"];
    const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: true });
    expect(res.identical).toBe(false);
    expect(res.changes).toHaveLength(2);
    expect(res.changes[0]).toMatchObject({
      originalStartLineNumber: 2,
      originalEndLineNumber: 2,
      modifiedStartLineNumber: 2,
      modifiedEndLineNumber: 2,
    });
    expect(res.changes[1]).toMatchObject({
      originalStartLineNumber: 4,
      originalEndLineNumber: 4,
      modifiedStartLineNumber: 4,
      modifiedEndLineNumber: 4,
    });
  });

  it("reports trim whitespace changes when ignoreTrimWhitespace is false", () => {
    const orig = ["  const x = 1;", "return x;"];
    const mod = ["const x = 1;", "return x;  "];
    const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
    expect(res.identical).toBe(false);
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].originalStartLineNumber).toBe(1);
    expect(res.changes[0].originalEndLineNumber).toBe(2);
    expect(res.changes[0].modifiedStartLineNumber).toBe(1);
    expect(res.changes[0].modifiedEndLineNumber).toBe(2);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
    expect(applyCharChanges(orig, mod, res.changes[0])).toBe(mod.join("\n"));
  });
});

describe("computeLineDiff — intra-line charChanges", () => {
  it("computes exact 1-based columns for middle word edits", () => {
    const orig = ["const foo = 1;"];
    const mod = ["const bar = 1;"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].charChanges).toEqual([
      {
        originalStartLineNumber: 1,
        originalStartColumn: 7,
        originalEndLineNumber: 1,
        originalEndColumn: 10,
        modifiedStartLineNumber: 1,
        modifiedStartColumn: 7,
        modifiedEndLineNumber: 1,
        modifiedEndColumn: 10,
      },
    ]);
    expect(applyCharChanges(orig, mod, res.changes[0])).toBe(mod[0]);
  });

  it("computes exact charChanges for prefix, suffix, pure insert, and pure delete edits", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["oldPrefix rest", "newPrefix rest"],
      ["rest oldSuffix", "rest newSuffix"],
      ["hello world", "hello big world"],
      ["hello big world", "hello world"],
      ["return oldValue;", "return newValue;"],
      ["alpha oldValue beta oldItem", "alpha newValue beta newItem"],
      ["a b", "x b y"],
      ["a b z", "x b"],
      ["a\t\r  b", "a   b"],
      ["fn(alpha, beta)", "fn(alpha, gamma, delta)"],
      ["unicode: café", "unicode: naïve"],
    ];

    for (const [o, m] of cases) {
      const res = computeLineDiff([o], [m], { ignoreTrimWhitespace: false });
      expect(res.changes).toHaveLength(1);
      expect(res.changes[0].charChanges).toBeDefined();
      expect(res.changes[0].charChanges!.length).toBeGreaterThan(0);
      expect(applyCharChanges([o], [m], res.changes[0])).toBe(m);
    }
  });

  it("computes exact multi-line hunk charChanges including cross-newline edits", () => {
    const orig = ["const a = 1;", "const b = 2;", "const c = 3;"];
    const mod = ["const a = 10;", "const b = 20;", "const c = 30;"];
    const res = computeLineDiff(orig, mod);
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].charChanges).toEqual([
      {
        originalStartLineNumber: 1,
        originalStartColumn: 12,
        originalEndLineNumber: 1,
        originalEndColumn: 12,
        modifiedStartLineNumber: 1,
        modifiedStartColumn: 12,
        modifiedEndLineNumber: 1,
        modifiedEndColumn: 13,
      },
      {
        originalStartLineNumber: 2,
        originalStartColumn: 12,
        originalEndLineNumber: 2,
        originalEndColumn: 12,
        modifiedStartLineNumber: 2,
        modifiedStartColumn: 12,
        modifiedEndLineNumber: 2,
        modifiedEndColumn: 13,
      },
      {
        originalStartLineNumber: 3,
        originalStartColumn: 12,
        originalEndLineNumber: 3,
        originalEndColumn: 12,
        modifiedStartLineNumber: 3,
        modifiedStartColumn: 12,
        modifiedEndLineNumber: 3,
        modifiedEndColumn: 13,
      },
    ]);
    expect(applyCharChanges(orig, mod, res.changes[0])).toBe(mod.join("\n"));

    // Cross-newline deletion: merging two lines into one
    const origMerge = ["foo(", "bar)"];
    const modMerge = ["foo(bar)"];
    const resMerge = computeLineDiff(origMerge, modMerge);
    expect(resMerge.changes).toHaveLength(1);
    expect(resMerge.changes[0].charChanges).toEqual([
      {
        originalStartLineNumber: 1,
        originalStartColumn: 5,
        originalEndLineNumber: 2,
        originalEndColumn: 1,
        modifiedStartLineNumber: 1,
        modifiedStartColumn: 5,
        modifiedEndLineNumber: 1,
        modifiedEndColumn: 5,
      },
    ]);
    expect(applyCharChanges(origMerge, modMerge, resMerge.changes[0])).toBe(
      modMerge.join("\n"),
    );
  });

  it("omits charChanges when computeCharChanges is false", () => {
    const orig = ["const foo = 1;"];
    const mod = ["const bar = 1;"];
    const res = computeLineDiff(orig, mod, { computeCharChanges: false });
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].charChanges).toBeUndefined();
  });

  it("falls back gracefully to a single enclosing charChange when token budget is exceeded", () => {
    // Exceeds MAX_CHAR_DIFF_TOKENS (4096) with 2500 distinct tokens per side
    const origTokens: string[] = [];
    const modTokens: string[] = [];
    for (let i = 0; i < 2500; i++) {
      origTokens.push(`a${i}`);
      modTokens.push(`b${i}`);
    }
    const orig = [`prefix ${origTokens.join(" ")} suffix`];
    const mod = [`prefix ${modTokens.join(" ")} suffix`];
    const res = computeLineDiff(orig, mod);
    expect(res.quitEarly).toBe(false);
    expect(res.changes).toHaveLength(1);
    expect(res.changes[0].charChanges).toHaveLength(1);
    expect(applyCharChanges(orig, mod, res.changes[0])).toBe(mod[0]);

    // Also test char diff edit-distance budget fallback on a smaller hunk when maxEditDistance is small
    const origSmall = ["a b c d e f g h"];
    const modSmall = ["1 2 3 4 5 6 7 8"];
    const resSmall = computeLineDiff(origSmall, modSmall, {
      maxEditDistance: 2,
    });
    expect(resSmall.quitEarly).toBe(false);
    expect(resSmall.changes).toHaveLength(1);
    expect(resSmall.changes[0].charChanges).toHaveLength(1);
    expect(applyCharChanges(origSmall, modSmall, resSmall.changes[0])).toBe(
      modSmall[0],
    );
  });
});

describe("computeLineDiff — deterministic maxEditDistance budget", () => {
  it("falls back to a single enclosing hunk with quitEarly=true when budget is exceeded", () => {
    const orig = [
      "common-header-1",
      "common-header-2",
      ...Array.from({ length: 20 }, (_, i) => `orig-${i}`),
      "common-footer-1",
    ];
    const mod = [
      "common-header-1",
      "common-header-2",
      ...Array.from({ length: 20 }, (_, i) => `mod-${i}`),
      "common-footer-1",
    ];

    const res = computeLineDiff(orig, mod, { maxEditDistance: 6 });
    expect(res.quitEarly).toBe(true);
    expect(res.identical).toBe(false);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 3,
        originalEndLineNumber: 22,
        modifiedStartLineNumber: 3,
        modifiedEndLineNumber: 22,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });

  it("handles maxEditDistance=0, negative values, and NaN deterministically", () => {
    const orig = ["a", "b"];
    const mod = ["a", "c"];

    const resZero = computeLineDiff(orig, mod, { maxEditDistance: 0 });
    expect(resZero.quitEarly).toBe(true);
    expect(resZero.identical).toBe(false);
    expect(applyLineChanges(orig, mod, resZero.changes)).toEqual(mod);

    const resNeg = computeLineDiff(orig, mod, { maxEditDistance: -10 });
    expect(resNeg.quitEarly).toBe(true);
    expect(applyLineChanges(orig, mod, resNeg.changes)).toEqual(mod);

    const resNaN = computeLineDiff(orig, mod, { maxEditDistance: Number.NaN });
    expect(resNaN.quitEarly).toBe(false);
    expect(applyLineChanges(orig, mod, resNaN.changes)).toEqual(mod);
  });

  it("terminates rapidly on large completely disjoint files under budget", () => {
    const orig = Array.from({ length: 5000 }, (_, i) => `left-${i}`);
    const mod = Array.from({ length: 5000 }, (_, i) => `right-${i}`);
    const res = computeLineDiff(orig, mod, { maxEditDistance: 128 });
    expect(res.quitEarly).toBe(true);
    expect(res.identical).toBe(false);
    expect(res.changes).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 5000,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 5000,
      },
    ]);
    expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
  });
});

describe("computeLineDiff — reconstruction property tests", () => {
  it("reconstructs modifiedLines exactly across 20+ varied structural cases", () => {
    const corpus: readonly (readonly [readonly string[], readonly string[]])[] =
      [
        [[], []],
        [[], ["only"]],
        [["only"], []],
        [["a"], ["b"]],
        [
          ["a", "b"],
          ["b", "a"],
        ],
        [
          ["a", "b", "c"],
          ["c", "b", "a"],
        ],
        [
          ["a", "a", "a"],
          ["a", "a"],
        ],
        [
          ["a", "a"],
          ["a", "a", "a", "a"],
        ],
        [
          ["", "", ""],
          ["", "x", ""],
        ],
        [
          ["1", "2", "3", "4", "5"],
          ["2", "4"],
        ],
        [
          ["2", "4"],
          ["1", "2", "3", "4", "5"],
        ],
        [
          ["a", "b", "c", "d"],
          ["a", "x", "y", "d"],
        ],
        [
          ["x", "a", "b", "c"],
          ["a", "b", "c", "y"],
        ],
        [
          ["a", "b", "c", "d", "e"],
          ["e", "a", "b", "c", "d"],
        ],
        [
          ["a", "b", "c", "d", "e"],
          ["b", "c", "d", "e", "a"],
        ],
        [
          [
            "function a() {",
            "  return 1;",
            "}",
            "",
            "function c() {",
            "  return 3;",
            "}",
          ],
          [
            "function a() {",
            "  return 1;",
            "}",
            "",
            "function b() {",
            "  return 2;",
            "}",
            "",
            "function c() {",
            "  return 3;",
            "}",
          ],
        ],
        [
          ["  indented", "\ttabbed", "plain"],
          ["indented", "tabbed", "plain  "],
        ],
        [
          ["dup", "x", "dup", "y", "dup"],
          ["dup", "z", "dup", "dup"],
        ],
        [
          ["alpha", "beta", "gamma", "delta", "epsilon"],
          ["ALPHA", "beta", "GAMMA", "delta", "EPSILON"],
        ],
        [
          ["line1", "line2", "line3"],
          ["line1_mod", "line2_mod", "line3_mod"],
        ],
        [
          ["a", "b", "c", "d", "e", "f", "g"],
          ["a", "b", "X", "c", "d", "Y", "Z", "g"],
        ],
        [["const x = 1;", "const y = 2;"], ["const x = 1; const y = 2;"]],
      ];

    for (const [orig, mod] of corpus) {
      const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
      expect(res.identical).toBe(res.changes.length === 0);
      expect(applyLineChanges(orig, mod, res.changes)).toEqual([...mod]);
      for (const change of res.changes) {
        if (
          change.originalEndLineNumber > 0 &&
          change.modifiedEndLineNumber > 0
        ) {
          const expectedText = mod
            .slice(
              change.modifiedStartLineNumber - 1,
              change.modifiedEndLineNumber,
            )
            .join("\n");
          expect(applyCharChanges(orig, mod, change)).toBe(expectedText);
        }
      }
    }
  });

  it("reconstructs 500-line documents under deterministic seeded random edits", () => {
    const seeds = [1, 42, 1337, 9001, 20260802];
    const vocabulary = [
      "const x = 1;",
      "const y = 2;",
      "return x + y;",
      "{",
      "}",
      "",
      "  if (ready) {",
      "    run();",
      "  }",
      "// comment",
    ];

    for (const seed of seeds) {
      const rng = createSeededRng(seed);
      const orig: string[] = [];
      for (let i = 0; i < 500; i++) {
        if (rng() < 0.3) {
          orig.push(vocabulary[Math.floor(rng() * vocabulary.length)]);
        } else {
          orig.push(`line_${i}_v0_${Math.floor(rng() * 50)}`);
        }
      }

      const mod = [...orig];
      // Apply 40 deterministic edits: inserts, deletes, modifications, block moves
      for (let op = 0; op < 40; op++) {
        const action = Math.floor(rng() * 4);
        const pos = Math.floor(rng() * (mod.length + 1));
        if (action === 0) {
          // Insert 1..4 lines
          const count = 1 + Math.floor(rng() * 4);
          const inserted = Array.from(
            { length: count },
            (_, k) => `ins_${seed}_${op}_${k}`,
          );
          mod.splice(pos, 0, ...inserted);
        } else if (action === 1 && mod.length > 0) {
          // Delete 1..4 lines
          const delPos = Math.min(pos, mod.length - 1);
          const count = 1 + Math.floor(rng() * 4);
          mod.splice(delPos, count);
        } else if (action === 2 && mod.length > 0) {
          // Modify an existing line in place
          const modPos = Math.min(pos, mod.length - 1);
          mod[modPos] = `${mod[modPos]}_edited_${op}`;
        } else if (mod.length > 6) {
          // Move a small block of 2 lines elsewhere
          const from = Math.floor(rng() * (mod.length - 2));
          const block = mod.splice(from, 2);
          const to = Math.floor(rng() * (mod.length + 1));
          mod.splice(to, 0, ...block);
        }
      }

      const res = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
      expect(res.quitEarly).toBe(false);
      expect(applyLineChanges(orig, mod, res.changes)).toEqual(mod);
      for (const change of res.changes) {
        if (
          change.originalEndLineNumber > 0 &&
          change.modifiedEndLineNumber > 0
        ) {
          const expectedText = mod
            .slice(
              change.modifiedStartLineNumber - 1,
              change.modifiedEndLineNumber,
            )
            .join("\n");
          expect(applyCharChanges(orig, mod, change)).toBe(expectedText);
        }
      }
    }
  });
});

describe("computeUnchangedRegions", () => {
  it("returns empty array when either document has zero lines", () => {
    expect(computeUnchangedRegions(0, 10, [])).toEqual([]);
    expect(computeUnchangedRegions(10, 0, [])).toEqual([]);
    expect(computeUnchangedRegions(0, 0, [])).toEqual([]);
  });

  it("emits a single region for identical files meeting minimumLineCount", () => {
    expect(computeUnchangedRegions(3, 3, [])).toEqual([]);
    expect(computeUnchangedRegions(4, 4, [])).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 4,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 4,
      },
    ]);
    expect(computeUnchangedRegions(50, 50, [])).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 50,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 50,
      },
    ]);
  });

  it("preserves top, middle, and bottom context around scattered hunks", () => {
    // 50-line file with changes at lines 15 and 35
    const changes: readonly ILineChange[] = [
      {
        originalStartLineNumber: 15,
        originalEndLineNumber: 15,
        modifiedStartLineNumber: 15,
        modifiedEndLineNumber: 15,
      },
      {
        originalStartLineNumber: 35,
        originalEndLineNumber: 35,
        modifiedStartLineNumber: 35,
        modifiedEndLineNumber: 35,
      },
    ];
    const regions = computeUnchangedRegions(50, 50, changes);
    expect(regions).toEqual([
      // Lines 1..14 before hunk 1 -> keep 12..14 visible -> collapse 1..11
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 11,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 11,
      },
      // Lines 16..34 between hunks -> keep 16..18 and 32..34 -> collapse 19..31
      {
        originalStartLineNumber: 19,
        originalEndLineNumber: 31,
        modifiedStartLineNumber: 19,
        modifiedEndLineNumber: 31,
      },
      // Lines 36..50 after hunk 2 -> keep 36..38 visible -> collapse 39..50
      {
        originalStartLineNumber: 39,
        originalEndLineNumber: 50,
        modifiedStartLineNumber: 39,
        modifiedEndLineNumber: 50,
      },
    ]);
  });

  it("omits gaps between adjacent hunks that fall below minimumLineCount after context", () => {
    // Gap between line 5 and line 15 is 9 lines (6..14).
    // With context=3 on both sides, remaining = 9 - 6 = 3 < minLines(4) -> omitted!
    const changes: readonly ILineChange[] = [
      {
        originalStartLineNumber: 5,
        originalEndLineNumber: 5,
        modifiedStartLineNumber: 5,
        modifiedEndLineNumber: 5,
      },
      {
        originalStartLineNumber: 15,
        originalEndLineNumber: 15,
        modifiedStartLineNumber: 15,
        modifiedEndLineNumber: 15,
      },
    ];
    expect(computeUnchangedRegions(20, 20, changes)).toEqual([]);

    // With gap = 10 lines (6..15), remaining = 10 - 6 = 4 >= 4 -> emitted!
    const changesExact: readonly ILineChange[] = [
      {
        originalStartLineNumber: 5,
        originalEndLineNumber: 5,
        modifiedStartLineNumber: 5,
        modifiedEndLineNumber: 5,
      },
      {
        originalStartLineNumber: 16,
        originalEndLineNumber: 16,
        modifiedStartLineNumber: 16,
        modifiedEndLineNumber: 16,
      },
    ];
    expect(computeUnchangedRegions(20, 20, changesExact)).toEqual([
      {
        originalStartLineNumber: 9,
        originalEndLineNumber: 12,
        modifiedStartLineNumber: 9,
        modifiedEndLineNumber: 12,
      },
    ]);
  });

  it("tracks shifted line numbers accurately across pure insertions and pure deletions", () => {
    // Pure insertion of 2 lines after original line 10 (orig 20 lines -> mod 22 lines)
    const insertChanges: readonly ILineChange[] = [
      {
        originalStartLineNumber: 10,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 11,
        modifiedEndLineNumber: 12,
      },
    ];
    expect(computeUnchangedRegions(20, 22, insertChanges)).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 7,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 7,
      },
      {
        originalStartLineNumber: 14,
        originalEndLineNumber: 20,
        modifiedStartLineNumber: 16,
        modifiedEndLineNumber: 22,
      },
    ]);

    // Pure deletion of original lines 11..12 after modified line 10 (orig 20 -> mod 18)
    const deleteChanges: readonly ILineChange[] = [
      {
        originalStartLineNumber: 11,
        originalEndLineNumber: 12,
        modifiedStartLineNumber: 10,
        modifiedEndLineNumber: 0,
      },
    ];
    expect(computeUnchangedRegions(20, 18, deleteChanges)).toEqual([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 7,
        modifiedStartLineNumber: 1,
        modifiedEndLineNumber: 7,
      },
      {
        originalStartLineNumber: 16,
        originalEndLineNumber: 20,
        modifiedStartLineNumber: 14,
        modifiedEndLineNumber: 18,
      },
    ]);
  });

  it("supports custom contextLines and minimumLineCount and integrates with computeLineDiff", () => {
    const orig = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
    const mod = [...orig];
    mod.splice(0, 0, "inserted-top-1", "inserted-top-2"); // pure insert at top
    mod[22] = "line 21 EDITED"; // edit in middle
    mod.splice(35, 3); // pure delete near bottom

    const diff = computeLineDiff(orig, mod, { ignoreTrimWhitespace: false });
    const regions = computeUnchangedRegions(
      orig.length,
      mod.length,
      diff.changes,
      2,
      3,
    );

    expect(regions.length).toBeGreaterThanOrEqual(2);
    for (const region of regions) {
      const origLen =
        region.originalEndLineNumber - region.originalStartLineNumber + 1;
      const modLen =
        region.modifiedEndLineNumber - region.modifiedStartLineNumber + 1;
      expect(origLen).toBe(modLen);
      expect(origLen).toBeGreaterThanOrEqual(3);
      for (let offset = 0; offset < origLen; offset++) {
        expect(orig[region.originalStartLineNumber - 1 + offset]).toBe(
          mod[region.modifiedStartLineNumber - 1 + offset],
        );
      }
    }
  });
});
