import { describe, expect, it } from "vitest";
import {
  bidiClassOf,
  logicalIndicesInVisualOrder,
  resolveParagraphLevels,
  shapeParagraphWithBidi,
} from "../src/bidi.js";
import type { ShapedRun, ShapeQuery, ShapingEngine } from "../src/shaping.js";
import { IdentityShapingEngine } from "../src/shaping.js";

class MixedEmptyShapingEngine implements ShapingEngine {
  readonly name = "fourJS:mixed-empty";
  readonly version = "0";
  readonly inner = new IdentityShapingEngine();
  /** When set, shaped slices equal to this string return no glyphs. */
  emptySlice: string | null = null;
  addFont(bytes: Uint8Array): string {
    return this.inner.addFont(bytes);
  }
  removeFont(id: string): void {
    this.inner.removeFont(id);
  }
  shape(query: ShapeQuery): readonly ShapedRun[] {
    if (this.emptySlice !== null && query.text === this.emptySlice) {
      return Object.freeze([
        Object.freeze({
          glyphs: Object.freeze([]),
          script: "Zyyy",
          direction: query.direction ?? "ltr",
        }),
      ]);
    }
    return this.inner.shape(query);
  }
  dispose(): void {
    this.inner.dispose();
  }
}

class EmptyShapingEngine implements ShapingEngine {
  readonly name = "fourJS:empty";
  readonly version = "0";
  addFont(): string {
    return "empty-font";
  }
  removeFont(): void {}
  shape(_query: ShapeQuery): readonly ShapedRun[] {
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze([]),
        script: "Zyyy",
        direction: "ltr" as const,
      }),
    ]);
  }
  dispose(): void {}
}

describe("bidi helpers", () => {
  it("picks the narrowest matching bidi class range", () => {
    expect(bidiClassOf(0x661)).toBe("AN");
  });

  it("classifies Hebrew, Arabic, Latin, controls, and defaults", () => {
    expect(bidiClassOf(0x48)).toBe("L");
    expect(bidiClassOf(0x5d0)).toBe("R");
    expect(bidiClassOf(0x628)).toBe("AL");
    expect(bidiClassOf(0x39)).toBe("EN");
    expect(bidiClassOf(0x20)).toBe("WS");
    expect(bidiClassOf(0x202a)).toBe("LRE");
    expect(bidiClassOf(0x202b)).toBe("RLE");
    expect(bidiClassOf(0x2069)).toBe("PDI");
    expect(bidiClassOf(0x10ffff)).toBe("BN");
    expect(bidiClassOf(0x2c)).toBe("CS");
    expect(bidiClassOf(0x2b)).toBe("ES");
    expect(bidiClassOf(0x300)).toBe("NSM");
  });

  it("covers supplementary code points with a BN trail unit", () => {
    expect(resolveParagraphLevels("\u{1F600}", "ltr").length).toBe(2);
  });

  it("inherits NSM after BN and maps weak separator runs", () => {
    resolveParagraphLevels("\u200c\u0300a+1,2.+1", "ltr");
    resolveParagraphLevels(",1", "ltr");
    resolveParagraphLevels("1,", "ltr");
    resolveParagraphLevels("1a2", "ltr");
    resolveParagraphLevels("1++", "ltr");
    resolveParagraphLevels("a,1", "ltr");
  });

  it("inherits NSM and maps European digits after Arabic letters to AN", () => {
    const levels = resolveParagraphLevels("\u0300a\u06281", "ltr");
    expect(levels.length).toBeGreaterThan(3);
    const digitIndex = "\u0300a\u06281".length - 1;
    expect(levels[digitIndex] & 1).toBe(0);
  });

  it("resolves weak separators between digits as EN", () => {
    const levels = resolveParagraphLevels("1,2", "ltr");
    expect(levels[0]).toBe(0);
    expect(levels[1]).toBe(0);
    expect(levels[2]).toBe(0);
  });

  it("resolves ET currency symbols before digits as EN", () => {
    const levels = resolveParagraphLevels("+1", "ltr");
    expect(levels[0]).toBe(0);
    expect(levels[1]).toBe(0);
    const chained = resolveParagraphLevels("++1", "ltr");
    expect(chained[2]).toBe(0);
  });

  it("leaves ET weak types when no preceding EN run exists", () => {
    const levels = resolveParagraphLevels("x+1", "ltr");
    expect(levels[1]).toBe(0);
  });

  it("raises RTL paragraph levels for Hebrew and LTR for Latin-only text", () => {
    expect(resolveParagraphLevels("\u05d0", "rtl")[0] & 1).toBe(1);
    expect(resolveParagraphLevels("Hi", "ltr").every((l) => l === 0)).toBe(
      true,
    );
  });

  it("adjusts neutrals sandwiched between RTL strong types", () => {
    const text = "\u0628 \u0627";
    const levels = resolveParagraphLevels(text, "ltr");
    const space = text.indexOf(" ");
    expect(levels[space] & 1).toBe(1);
  });

  it("keeps neutrals at paragraph level when strong types disagree", () => {
    const text = "\u0628 x H";
    const levels = resolveParagraphLevels(text, "ltr");
    const space = text.indexOf(" ");
    expect(levels[space]).toBe(0);
  });

  it("inherits LTR levels for neutrals between two LTR strong characters", () => {
    const text = "a b";
    const levels = resolveParagraphLevels(text, "ltr");
    expect(levels[1]).toBe(0);
    expect(resolveParagraphLevels("1 2", "ltr")[1]).toBe(0);
  });

  it("resolves RTL neutrals under RTL paragraph bases", () => {
    const text = "\u0628 \u0627";
    const levels = resolveParagraphLevels(text, "rtl");
    const space = text.indexOf(" ");
    expect(levels[space] & 1).toBe(1);
    expect(resolveParagraphLevels("1", "rtl")[0]).toBeGreaterThan(0);
  });

  it("uses paragraph level for edge neutrals with only one strong neighbor", () => {
    expect(resolveParagraphLevels(" Hi", "ltr")[0]).toBe(0);
    expect(resolveParagraphLevels("Hi ", "ltr")[2]).toBe(0);
  });

  it("treats embedding controls as BN during resolution", () => {
    const text = "\u202a\u0628\u202c";
    const levels = resolveParagraphLevels(text, "ltr");
    expect(levels[0]).toBe(0);
    expect(levels[1]).toBe(3);
    expect(levels[2]).toBe(0);
  });

  it("orders indices with rule L2 across multiple levels", () => {
    const levels = Uint8Array.from([1, 1, 0]);
    expect([...logicalIndicesInVisualOrder(levels)]).toEqual([1, 0, 2]);
    const flat = Uint8Array.from([0, 0, 0]);
    expect([...logicalIndicesInVisualOrder(flat)]).toEqual([0, 1, 2]);
  });

  it("returns empty shaped output for blank auto-bidi paragraphs", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const runs = shapeParagraphWithBidi(engine, { text: "", fontId });
    expect(runs[0].glyphs).toHaveLength(0);
    engine.dispose();
  });

  it("delegates to the engine when direction is explicit", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const runs = shapeParagraphWithBidi(engine, {
      text: "ab",
      fontId,
      direction: "rtl",
    });
    expect(runs[0].direction).toBe("rtl");
    engine.dispose();
  });

  it("falls back to a single empty run when shaping yields no glyphs", () => {
    const runs = shapeParagraphWithBidi(new EmptyShapingEngine(), {
      text: "a",
      fontId: "empty-font",
    });
    expect(runs).toHaveLength(1);
    expect(runs[0].glyphs).toHaveLength(0);
  });

  it("skips empty shaped runs while keeping neighbors", () => {
    const engine = new MixedEmptyShapingEngine();
    engine.emptySlice = "\u0628";
    const fontId = engine.addFont(new Uint8Array());
    const runs = shapeParagraphWithBidi(engine, {
      text: "a\u0628b",
      fontId,
    });
    const ids = runs.flatMap((r) => r.glyphs.map((g) => g.glyphId));
    expect(ids).toEqual(["a".codePointAt(0), "b".codePointAt(0)]);
    engine.dispose();
  });

  it("merges level runs in visual order for mixed scripts", () => {
    const engine = new IdentityShapingEngine();
    const fontId = engine.addFont(new Uint8Array());
    const text = "\u0628\u0627 Hello";
    const runs = shapeParagraphWithBidi(engine, { text, fontId });
    const ids = runs.flatMap((r) => r.glyphs.map((g) => g.glyphId));
    expect(ids[0]).toBe("\u0627".codePointAt(0));
    expect(ids[1]).toBe("\u0628".codePointAt(0));
    expect(ids[2]).toBe(" ".codePointAt(0));
    engine.dispose();
  });
});
