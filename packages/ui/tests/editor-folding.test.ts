import { describe, expect, it } from "vitest";

import {
  computeIndentFoldingRanges,
  DEFAULT_FOLDING_MARKERS,
  FoldingController,
  FoldingRangeKind,
  type FoldingRange,
  type FoldingRangeProvider,
  type IFoldingChangedEvent,
} from "../src/editor/folding.js";
import { resolveEditorOptions } from "../src/editor/options.js";
import { TextModel } from "../src/editor/text-model.js";
import {
  CancellationTokenSource,
  EndOfLineSequence,
  Range,
  type CancellationToken,
} from "../src/editor/types.js";
import { ViewportManager } from "../src/editor/viewport.js";

function createDeferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("computeIndentFoldingRanges", () => {
  it("returns empty array for empty, single-line, blank-only, or flat documents", () => {
    expect(computeIndentFoldingRanges(new TextModel(""))).toEqual([]);
    expect(computeIndentFoldingRanges(new TextModel("single line"))).toEqual(
      [],
    );
    expect(computeIndentFoldingRanges(new TextModel("   \n\t\n  "))).toEqual(
      [],
    );
    expect(
      computeIndentFoldingRanges(new TextModel("line 1\nline 2\nline 3")),
    ).toEqual([]);
  });

  it("computes nested indent-based folding ranges and handles blank lines properly", () => {
    const code = [
      "function foo() {", // 1 (indent 0)
      "  if (a) {", // 2 (indent 2)
      "    x();", // 3 (indent 4)
      "", // 4 (blank inside if)
      "    y();", // 5 (indent 4)
      "  }", // 6 (indent 2)
      "   ", // 7 (blank inside foo)
      "  return 1;", // 8 (indent 2)
      "}", // 9 (indent 0)
      "", // 10 (trailing blank between functions)
      "function bar() {", // 11 (indent 0)
      "  z();", // 12 (indent 2)
      "}", // 13 (indent 0)
      "", // 14 (trailing blank at EOF)
    ].join("\n");

    const ranges = computeIndentFoldingRanges(new TextModel(code));
    expect(ranges).toEqual([
      { start: 1, end: 8 },
      { start: 2, end: 5 },
      { start: 11, end: 12 },
    ]);
  });

  it("excludes trailing blank lines in off-side (Python-style) indentation", () => {
    const python = [
      "def foo():", // 1
      "    a = 1", // 2
      "", // 3 (interior blank)
      "    b = 2", // 4
      "", // 5 (trailing blank before bar)
      "def bar():", // 6
      "    c = 3", // 7
      "    ", // 8 (trailing blank at EOF)
    ].join("\n");

    const ranges = computeIndentFoldingRanges(new TextModel(python));
    expect(ranges).toEqual([
      { start: 1, end: 4 },
      { start: 6, end: 7 },
    ]);
  });

  it("handles uneven dedents across multiple indentation levels", () => {
    const text = [
      "a", // 1 (0)
      "    b", // 2 (4)
      "      c", // 3 (6)
      "  d", // 4 (2)
      "    e", // 5 (4)
    ].join("\n");

    expect(computeIndentFoldingRanges(new TextModel(text))).toEqual([
      { start: 1, end: 5 },
      { start: 2, end: 3 },
      { start: 4, end: 5 },
    ]);
  });

  it("respects tabs vs spaces and tabSize alignment", () => {
    const text = [
      "root", // 1 (0)
      "\tchildA", // 2 (tabSize=4 -> 4, tabSize=2 -> 2)
      "    childB", // 3 (4)
      "  \tmixed", // 4 (tabSize=4 -> 4, tabSize=2 -> 4)
      "\t  deep", // 5 (tabSize=4 -> 6, tabSize=2 -> 4)
    ].join("\n");

    const model4 = new TextModel(text, "plaintext", undefined, { tabSize: 4 });
    expect(computeIndentFoldingRanges(model4)).toEqual([
      { start: 1, end: 5 },
      { start: 4, end: 5 },
    ]);

    expect(computeIndentFoldingRanges(model4, { tabSize: 2 })).toEqual([
      { start: 1, end: 5 },
      { start: 2, end: 5 },
    ]);

    // Invalid / non-positive tabSize normalizes safely (clamped to 1: indents 0, 1, 4, 3, 3).
    expect(computeIndentFoldingRanges(model4, { tabSize: 0 })).toEqual([
      { start: 1, end: 5 },
      { start: 2, end: 5 },
    ]);
    expect(computeIndentFoldingRanges(model4, { tabSize: Number.NaN })).toEqual(
      [
        { start: 1, end: 5 },
        { start: 4, end: 5 },
      ],
    );
  });

  it("extracts #region/#endregion markers across JS, Python, CSS, and HTML styles", () => {
    const doc = [
      "// #region Outer", // 1
      "// region NestedJS", // 2
      "const a = 1;", // 3
      "// endregion", // 4
      "#region PyStyle", // 5
      "x = 1", // 6
      "# endregion", // 7
      "/* #region CSS */", // 8
      ".btn {}", // 9
      "/* #endregion */", // 10
      "<!-- #region HTML -->", // 11
      "<div/>", // 12
      "<!-- #endregion -->", // 13
      "// #endregion Outer", // 14
      "// #endregion StrayEnd", // 15 (ignored)
      "// #region Unclosed", // 16 (ignored)
      "const end = true;", // 17
    ].join("\n");

    expect(DEFAULT_FOLDING_MARKERS.start.test("  // #region test")).toBe(true);
    expect(DEFAULT_FOLDING_MARKERS.end.test("  // #endregion")).toBe(true);

    const ranges = computeIndentFoldingRanges(new TextModel(doc));
    expect(ranges).toEqual([
      { start: 1, end: 14, kind: FoldingRangeKind.Region },
      { start: 2, end: 4, kind: FoldingRangeKind.Region },
      { start: 5, end: 7, kind: FoldingRangeKind.Region },
      { start: 8, end: 10, kind: FoldingRangeKind.Region },
      { start: 11, end: 13, kind: FoldingRangeKind.Region },
    ]);
  });

  it("gives marker ranges priority over indent ranges starting on the same line", () => {
    const doc = [
      "// #region Indented", // 1 (indent 0, marker start)
      "  const a = 1;", // 2 (indent 2)
      "  const b = 2;", // 3 (indent 2)
      "// #endregion", // 4 (indent 0, marker end)
    ].join("\n");

    const ranges = computeIndentFoldingRanges(new TextModel(doc));
    expect(ranges).toEqual([
      { start: 1, end: 4, kind: FoldingRangeKind.Region },
    ]);
  });

  it("supports custom stateful global/sticky markers and disabling markers via null", () => {
    const doc = [
      "BEGIN", // 1
      "content", // 2
      "END", // 3
      "BEGIN", // 4
      "more", // 5
      "END", // 6
    ].join("\n");

    const globalMarkers = {
      start: /^BEGIN/g,
      end: /^END/y,
    };
    expect(
      computeIndentFoldingRanges(new TextModel(doc), {
        markers: globalMarkers,
      }),
    ).toEqual([
      { start: 1, end: 3, kind: FoldingRangeKind.Region },
      { start: 4, end: 6, kind: FoldingRangeKind.Region },
    ]);

    const regionDoc = ["// #region A", "// line 2", "// #endregion"].join("\n");
    // With markers disabled, the three consecutive // lines form a comment block instead.
    expect(
      computeIndentFoldingRanges(new TextModel(regionDoc), { markers: null }),
    ).toEqual([{ start: 1, end: 3, kind: FoldingRangeKind.Comment }]);
  });

  it("extracts consecutive // and # line comments and multi-line /* */ block comments", () => {
    const doc = [
      "// slash 1", // 1
      "// slash 2", // 2
      "// slash 3", // 3
      "# hash 1", // 4
      "# hash 2", // 5
      "const code = 1;", // 6
      "// single line comment only", // 7
      "const more = 2;", // 8
      "/* single-line block comment */", // 9
      "/**", // 10
      " * doc line 1", // 11
      " * doc line 2", // 12
      " */", // 13
      "// #region WithComments", // 14
      "// comment inside region 1", // 15
      "// comment inside region 2", // 16
      "const inRegion = 3;", // 17
      "// #endregion", // 18
      "/* unclosed block comment", // 19
      "still open", // 20
    ].join("\n");

    const ranges = computeIndentFoldingRanges(new TextModel(doc));
    expect(ranges).toEqual([
      { start: 1, end: 3, kind: FoldingRangeKind.Comment },
      { start: 4, end: 5, kind: FoldingRangeKind.Comment },
      { start: 10, end: 13, kind: FoldingRangeKind.Comment },
      { start: 14, end: 18, kind: FoldingRangeKind.Region },
      { start: 15, end: 16, kind: FoldingRangeKind.Comment },
    ]);
  });

  it("respects maxRanges cap and preserves shallower nesting levels first", () => {
    const doc = [
      "a", // 1 (L1: 1..3)
      "  b", // 2 (L2: 2..3)
      "    c", // 3
      "d", // 4 (L1: 4..6)
      "  e", // 5 (L2: 5..6)
      "    f", // 6
    ].join("\n");

    const model = new TextModel(doc);
    expect(computeIndentFoldingRanges(model, { maxRanges: 0 })).toEqual([]);
    expect(computeIndentFoldingRanges(model, { maxRanges: -5 })).toEqual([]);
    expect(computeIndentFoldingRanges(model, { maxRanges: 2 })).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 6 },
    ]);
    expect(
      computeIndentFoldingRanges(model, { maxRanges: Number.NaN }).length,
    ).toBe(4);
  });
});

describe("FoldingController", () => {
  const nestedDoc = [
    "class Demo {", // 1  (L1: 1..15)
    "  // header comment 1", // 2  (L2: 2..3, comment)
    "  // header comment 2", // 3
    "  // #region Methods", // 4  (L2: 4..14, region)
    "  alpha() {", // 5  (L3: 5..9)
    "    if (ok) {", // 6  (L4: 6..8)
    "      step1();", // 7
    "      step2();", // 8
    "    }", // 9
    "  }", // 10
    "  beta() {", // 11 (L3: 11..12)
    "    work();", // 12
    "  }", // 13
    "  // #endregion", // 14
    "  done = true;", // 15
    "}", // 16
  ].join("\n");

  it("computes initial regions, levels, fold states, and sticky scopes", () => {
    const model = new TextModel(nestedDoc);
    const ctrl = new FoldingController(model);

    const regions = ctrl.getRegions();
    expect(regions).toEqual([
      { startLineNumber: 1, endLineNumber: 15, isCollapsed: false, level: 1 },
      {
        startLineNumber: 2,
        endLineNumber: 3,
        isCollapsed: false,
        kind: FoldingRangeKind.Comment,
        level: 2,
      },
      {
        startLineNumber: 4,
        endLineNumber: 14,
        isCollapsed: false,
        kind: FoldingRangeKind.Region,
        level: 2,
      },
      { startLineNumber: 5, endLineNumber: 9, isCollapsed: false, level: 3 },
      { startLineNumber: 6, endLineNumber: 8, isCollapsed: false, level: 4 },
      { startLineNumber: 11, endLineNumber: 12, isCollapsed: false, level: 3 },
    ]);

    expect(ctrl.getRegionAtLine(5)).toEqual({
      startLineNumber: 5,
      endLineNumber: 9,
      isCollapsed: false,
      level: 3,
    });
    expect(ctrl.getRegionAtLine(7)).toBeNull();
    expect(ctrl.getRegionAtLine(16)).toBeNull();

    expect(ctrl.getFoldState(1)).toBe("expanded");
    expect(ctrl.getFoldState(7)).toBe("none");

    // Sticky scopes exclude Comment (and Imports) ranges.
    expect(ctrl.getStickyScopes()).toEqual([
      { startLineNumber: 1, endLineNumber: 15 },
      { startLineNumber: 4, endLineNumber: 14 },
      { startLineNumber: 5, endLineNumber: 9 },
      { startLineNumber: 6, endLineNumber: 8 },
      { startLineNumber: 11, endLineNumber: 12 },
    ]);

    // Integration check with ViewportManager.setStickyScopes
    const options = resolveEditorOptions({ stickyScroll: { enabled: true } });
    const viewport = new ViewportManager(model, options, 600, 120);
    viewport.setStickyScopes(ctrl.getStickyScopes());
    viewport.setScrollTop(options.fontInfo.lineHeight * 6); // line 7 at top
    expect(viewport.getStickyScrollLines()).toEqual([1, 4, 5, 6]);

    viewport.dispose();
    ctrl.dispose();
  });

  it("supports fold, unfold, recursive unfold, toggleFold, and emits onDidChangeFolding", () => {
    const model = new TextModel(nestedDoc);
    const ctrl = new FoldingController(model);
    const events: IFoldingChangedEvent[] = [];
    const sub = ctrl.onDidChangeFolding((e) => events.push(e));

    // Fold at start line 5
    expect(ctrl.fold(5)).toBe(true);
    expect(ctrl.getFoldState(5)).toBe("collapsed");
    expect(ctrl.getHiddenRanges()).toEqual([
      { startLineNumber: 6, endLineNumber: 9 },
    ]);
    expect(ctrl.isLineHidden(5)).toBe(false);
    expect(ctrl.isLineHidden(6)).toBe(true);
    expect(ctrl.isLineHidden(9)).toBe(true);
    expect(ctrl.isLineHidden(10)).toBe(false);
    expect(events.length).toBe(1);

    // Re-folding already collapsed region is a no-op
    expect(ctrl.fold(5)).toBe(false);
    expect(events.length).toBe(1);

    // Fold from an interior line (line 12 inside 11..12)
    expect(ctrl.fold(12)).toBe(true);
    expect(ctrl.getFoldState(11)).toBe("collapsed");
    expect(ctrl.getHiddenRanges()).toEqual([
      { startLineNumber: 6, endLineNumber: 9 },
      { startLineNumber: 12, endLineNumber: 12 },
    ]);

    // Binary search checks across multiple disjoint hidden intervals
    expect(ctrl.isLineHidden(1)).toBe(false);
    expect(ctrl.isLineHidden(8)).toBe(true);
    expect(ctrl.isLineHidden(10)).toBe(false);
    expect(ctrl.isLineHidden(12)).toBe(true);
    expect(ctrl.isLineHidden(15)).toBe(false);

    // Fold outside any region returns false
    expect(ctrl.fold(16)).toBe(false);
    expect(ctrl.toggleFold(16)).toBe(false);
    expect(ctrl.unfold(16)).toBe(false);

    // Fold outer region 4..14 -> nested collapsed ranges merge into 5..14
    expect(ctrl.fold(4)).toBe(true);
    expect(ctrl.getHiddenRanges()).toEqual([
      { startLineNumber: 5, endLineNumber: 14 },
    ]);

    // Non-recursive unfold of 4 leaves children 5 and 11 collapsed
    expect(ctrl.unfold(4, false)).toBe(true);
    expect(ctrl.getFoldState(4)).toBe("expanded");
    expect(ctrl.getFoldState(5)).toBe("collapsed");
    expect(ctrl.getFoldState(11)).toBe("collapsed");

    // Non-recursive unfold of already expanded 4 returns false
    expect(ctrl.unfold(4, false)).toBe(false);

    // Recursive unfold of already expanded 4 expands collapsed descendants 5 and 11!
    expect(ctrl.unfold(4, true)).toBe(true);
    expect(ctrl.getFoldState(5)).toBe("expanded");
    expect(ctrl.getFoldState(11)).toBe("expanded");
    expect(ctrl.getHiddenRanges()).toEqual([]);

    // Recursive unfold when nothing inside is collapsed returns false
    expect(ctrl.unfold(4, true)).toBe(false);

    // Recursive unfold from interior line inside expanded outer with collapsed child
    expect(ctrl.fold(6)).toBe(true);
    expect(ctrl.unfold(10, true)).toBe(true); // line 10 is inside 4..14 (expanded), unfolds child 6..8
    expect(ctrl.getFoldState(6)).toBe("expanded");

    // Unfold from interior line of collapsed region (non-recursive)
    expect(ctrl.fold(6)).toBe(true);
    expect(ctrl.unfold(7, false)).toBe(true);
    expect(ctrl.getFoldState(6)).toBe("expanded");

    // Recursive unfold of region 5..9 stops before sibling 11..12
    expect(ctrl.fold(5)).toBe(true);
    expect(ctrl.fold(6)).toBe(true);
    expect(ctrl.fold(11)).toBe(true);
    expect(ctrl.unfold(5, true)).toBe(true);
    expect(ctrl.getFoldState(5)).toBe("expanded");
    expect(ctrl.getFoldState(6)).toBe("expanded");
    expect(ctrl.getFoldState(11)).toBe("collapsed");
    expect(ctrl.unfold(11, false)).toBe(true);

    // Toggle fold on start line and interior line
    expect(ctrl.toggleFold(11)).toBe(true);
    expect(ctrl.getFoldState(11)).toBe("collapsed");
    expect(ctrl.toggleFold(12)).toBe(true);
    expect(ctrl.getFoldState(11)).toBe("expanded");

    sub.dispose();
    ctrl.dispose();
  });

  it("supports foldAll, unfoldAll, foldLevel, foldAllBlockComments, and foldAllMarkerRegions", () => {
    const model = new TextModel(nestedDoc);
    const ctrl = new FoldingController(model);
    let changeCount = 0;
    ctrl.onDidChangeFolding(() => {
      changeCount++;
    });

    ctrl.foldAll();
    expect(ctrl.getRegions().every((r) => r.isCollapsed)).toBe(true);
    expect(ctrl.getHiddenRanges()).toEqual([
      { startLineNumber: 2, endLineNumber: 15 },
    ]);
    expect(changeCount).toBe(1);

    // Idempotent foldAll does not emit again
    ctrl.foldAll();
    expect(changeCount).toBe(1);

    ctrl.unfoldAll();
    expect(ctrl.getRegions().every((r) => !r.isCollapsed)).toBe(true);
    expect(ctrl.getHiddenRanges()).toEqual([]);
    expect(changeCount).toBe(2);

    // Idempotent unfoldAll does not emit again
    ctrl.unfoldAll();
    expect(changeCount).toBe(2);

    // foldLevel(1), foldLevel(2), foldLevel(3)
    ctrl.foldLevel(1);
    expect(
      ctrl
        .getRegions()
        .filter((r) => r.isCollapsed)
        .map((r) => r.startLineNumber),
    ).toEqual([1]);

    ctrl.foldLevel(2);
    expect(
      ctrl
        .getRegions()
        .filter((r) => r.isCollapsed)
        .map((r) => r.startLineNumber),
    ).toEqual([2, 4]);

    ctrl.foldLevel(3);
    expect(
      ctrl
        .getRegions()
        .filter((r) => r.isCollapsed)
        .map((r) => r.startLineNumber),
    ).toEqual([5, 11]);

    // Calling foldLevel(3) again is a no-op; invalid levels are ignored
    const countBefore = changeCount;
    ctrl.foldLevel(3);
    ctrl.foldLevel(0);
    ctrl.foldLevel(-2);
    ctrl.foldLevel(Number.NaN);
    expect(changeCount).toBe(countBefore);

    // foldAllBlockComments
    ctrl.unfoldAll();
    ctrl.foldAllBlockComments();
    expect(
      ctrl
        .getRegions()
        .filter((r) => r.isCollapsed)
        .map((r) => r.startLineNumber),
    ).toEqual([2]);
    const afterComments = changeCount;
    ctrl.foldAllBlockComments();
    expect(changeCount).toBe(afterComments);

    // foldAllMarkerRegions
    ctrl.unfoldAll();
    ctrl.foldAllMarkerRegions();
    expect(
      ctrl
        .getRegions()
        .filter((r) => r.isCollapsed)
        .map((r) => r.startLineNumber),
    ).toEqual([4]);
    const afterMarkers = changeCount;
    ctrl.foldAllMarkerRegions();
    expect(changeCount).toBe(afterMarkers);

    ctrl.dispose();
  });

  it("unfoldIfHidden expands all enclosing collapsed regions and integrates with ViewportManager", () => {
    const model = new TextModel(nestedDoc);
    const ctrl = new FoldingController(model);
    const viewport = new ViewportManager(model, resolveEditorOptions());

    ctrl.onDidChangeFolding((e) => {
      viewport.setHiddenAreas(e.hiddenRanges);
    });

    ctrl.foldAll();
    expect(ctrl.isLineHidden(7)).toBe(true);
    expect(viewport.getTotalViewLineCount()).toBe(2); // lines 1 and 16 visible

    // Unfold line 6 (start of 6..8): unfolds 1..15, 4..14, 5..9, but keeps 6..8 collapsed!
    expect(ctrl.unfoldIfHidden(6)).toBe(true);
    expect(ctrl.isLineHidden(6)).toBe(false);
    expect(ctrl.getFoldState(6)).toBe("collapsed");
    expect(ctrl.isLineHidden(7)).toBe(true);

    // Now unfold line 7 -> unfolds 6..8
    expect(ctrl.unfoldIfHidden(7)).toBe(true);
    expect(ctrl.isLineHidden(7)).toBe(false);
    expect(ctrl.getFoldState(6)).toBe("expanded");

    // Calling unfoldIfHidden on an already-visible line returns false
    expect(ctrl.unfoldIfHidden(7)).toBe(false);

    viewport.dispose();
    ctrl.dispose();
  });

  it("merges adjacent hidden intervals from back-to-back collapsed regions", () => {
    const model = new TextModel("1\n2\n3\n4\n5\n6");
    const provider: FoldingRangeProvider = {
      provideFoldingRanges: () => [
        { start: 1, end: 3 },
        { start: 3, end: 5 },
      ],
    };
    const ctrl = new FoldingController(model, { provider });
    ctrl.foldAll();
    // [2..3] and [4..5] are adjacent -> merged into [2..5]
    expect(ctrl.getHiddenRanges()).toEqual([
      { startLineNumber: 2, endLineNumber: 5 },
    ]);
    ctrl.dispose();
  });

  it("supports synchronous FoldingRangeProvider, sanitization, custom kind, and null/undefined fallback", async () => {
    const code = [
      "import a", // 1
      "import b", // 2
      "fn main() {", // 3
      "  body();", // 4
      "}", // 5
    ].join("\n");
    const model = new TextModel(code);

    const customKind: string = "custom-section";
    let mode: "ranges" | "empty" | "null" | "undefined" = "ranges";
    const provider: FoldingRangeProvider = {
      provideFoldingRanges: () => {
        if (mode === "empty") return [];
        if (mode === "null") return null;
        if (mode === "undefined") return undefined;
        const list: FoldingRange[] = [
          { start: 1, end: 2, kind: FoldingRangeKind.Imports },
          { start: 3, end: 99, kind: customKind }, // clamped to 5
          { start: 3, end: 4 }, // duplicate start ignored
          { start: 4, end: 4 }, // invalid start >= end ignored
          { start: Number.NaN, end: 5 }, // non-finite ignored
        ];
        return list;
      },
    };

    const ctrl = new FoldingController(model, { provider });
    expect(ctrl.getRegions()).toEqual([
      {
        startLineNumber: 1,
        endLineNumber: 2,
        isCollapsed: false,
        kind: FoldingRangeKind.Imports,
        level: 1,
      },
      {
        startLineNumber: 3,
        endLineNumber: 5,
        isCollapsed: false,
        kind: "custom-section",
        level: 1,
      },
    ]);
    // Sticky scopes exclude Imports
    expect(ctrl.getStickyScopes()).toEqual([
      { startLineNumber: 3, endLineNumber: 5 },
    ]);

    // Collapse line 3, refresh -> collapsed state preserved
    ctrl.fold(3);
    await ctrl.refresh();
    expect(ctrl.getFoldState(3)).toBe("collapsed");

    // Provider returning [] explicitly clears regions
    mode = "empty";
    await ctrl.refresh();
    expect(ctrl.getRegions()).toEqual([]);

    // Provider returning null falls back to indent folding ([3..4])
    mode = "null";
    await ctrl.refresh();
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 3, endLineNumber: 4, isCollapsed: false, level: 1 },
    ]);

    // Provider returning undefined also falls back to indent folding
    ctrl.fold(3);
    mode = "undefined";
    await ctrl.refresh();
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 3, endLineNumber: 4, isCollapsed: true, level: 1 },
    ]);

    // setProvider(null) switches directly back to indent folding and preserves collapsed state
    ctrl.setProvider(null);
    await ctrl.refresh();
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 3, endLineNumber: 4, isCollapsed: true, level: 1 },
    ]);

    ctrl.dispose();
  });

  it("handles async FoldingRangeProvider, cancels stale races, and respects external CancellationToken", async () => {
    const model = new TextModel("a\n  b\nc\n  d\ne\n  f");
    const ctrl = new FoldingController(model);

    const req1 = createDeferred<readonly FoldingRange[] | null>();
    const req2 = createDeferred<readonly FoldingRange[] | null>();
    const tokens: CancellationToken[] = [];
    let callIdx = 0;

    const asyncProvider: FoldingRangeProvider = {
      provideFoldingRanges: (_m, _ctx, token) => {
        tokens.push(token);
        callIdx++;
        if (callIdx === 1) return req1.promise;
        return req2.promise;
      },
    };

    // setProvider triggers call 1 in background
    ctrl.setProvider(asyncProvider);
    expect(tokens.length).toBe(1);
    expect(tokens[0].isCancellationRequested).toBe(false);

    // Explicit refresh triggers call 2, cancelling call 1!
    const p2 = ctrl.refresh();
    expect(tokens.length).toBe(2);
    expect(tokens[0].isCancellationRequested).toBe(true);
    expect(tokens[1].isCancellationRequested).toBe(false);

    // Resolve call 2 first
    req2.resolve([{ start: 1, end: 4 }]);
    await p2;
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 1, endLineNumber: 4, isCollapsed: false, level: 1 },
    ]);

    // Stale call 1 resolves later -> must be ignored!
    req1.resolve([{ start: 2, end: 6 }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 1, endLineNumber: 4, isCollapsed: false, level: 1 },
    ]);

    // Pre-cancelled external token skips provider call entirely
    const preCancelled = new CancellationTokenSource();
    preCancelled.cancel();
    await ctrl.refresh(preCancelled.token);
    expect(tokens.length).toBe(2);
    preCancelled.dispose();

    // External token cancelled mid-flight discards async result
    const req3 = createDeferred<readonly FoldingRange[]>();
    const midCts = new CancellationTokenSource();
    ctrl.setProvider({
      provideFoldingRanges: () => req3.promise,
    });
    const p3 = ctrl.refresh(midCts.token);
    midCts.cancel();
    req3.resolve([{ start: 3, end: 6 }]);
    await p3;
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 1, endLineNumber: 4, isCollapsed: false, level: 1 },
    ]);
    midCts.dispose();

    // External token cancelled synchronously inside sync provider discards result
    const syncCts = new CancellationTokenSource();
    ctrl.setProvider({
      provideFoldingRanges: () => {
        syncCts.cancel();
        return [{ start: 2, end: 5 }];
      },
    });
    await ctrl.refresh(syncCts.token);
    syncCts.dispose();

    // Rejected async provider in background setProvider does not cause unhandled rejection
    const failing = createDeferred<readonly FoldingRange[]>();
    ctrl.setProvider({
      provideFoldingRanges: () => failing.promise,
    });
    failing.reject(new Error("provider failure"));
    await Promise.resolve();
    await Promise.resolve();

    // Disposing while async request is in flight ignores resolution
    const req4 = createDeferred<readonly FoldingRange[]>();
    let disposedToken: CancellationToken | undefined;
    ctrl.setProvider({
      provideFoldingRanges: (_m, _ctx, token) => {
        disposedToken = token;
        return req4.promise;
      },
    });
    ctrl.dispose();
    expect(disposedToken?.isCancellationRequested).toBe(true);
    req4.resolve([{ start: 1, end: 6 }]);
    await Promise.resolve();
    expect(ctrl.getRegions()).toEqual([]);
  });

  it("tracks edits in indent mode: shifts folded regions and auto-unfolds on interior edits", () => {
    const code = [
      "const header = 0;", // 1
      "function a() {", // 2
      "  const x = 1;", // 3
      "  const y = 2;", // 4
      "}", // 5
      "function b() {", // 6
      "  const z = 3;", // 7
      "}", // 8
    ].join("\n");

    const model = new TextModel(code);
    const ctrl = new FoldingController(model);

    // Fold both functions: [2..4] and [6..7]
    expect(ctrl.fold(2)).toBe(true);
    expect(ctrl.fold(6)).toBe(true);

    // 1. Insert 2 lines strictly before line 2 -> both shift down by +2 and stay collapsed
    model.applyEdits([
      { range: new Range(1, 1, 1, 1), text: "const p = 1;\nconst q = 2;\n" },
    ]);
    expect(ctrl.getRegionAtLine(4)).toEqual({
      startLineNumber: 4,
      endLineNumber: 6,
      isCollapsed: true,
      level: 1,
    });
    expect(ctrl.getRegionAtLine(8)).toEqual({
      startLineNumber: 8,
      endLineNumber: 9,
      isCollapsed: true,
      level: 1,
    });

    // 2. Delete line 3 (full line immediately before line 4, endColumn === 1) -> shifts up by -1, stays collapsed
    model.applyEdits([{ range: new Range(3, 1, 4, 1), text: "" }]);
    expect(ctrl.getFoldState(3)).toBe("collapsed");
    expect(ctrl.getFoldState(7)).toBe("collapsed");

    // 3. Edit header line 3 without newlines -> stays collapsed
    model.applyEdits([{ range: new Range(3, 10, 3, 11), text: "alpha" }]);
    expect(ctrl.getFoldState(3)).toBe("collapsed");

    // 4. Insert line at column 1 of header line 3 -> shifts down to line 4 and stays collapsed
    model.applyEdits([{ range: new Range(3, 1, 3, 1), text: "// note\r\n" }]);
    expect(ctrl.getFoldState(4)).toBe("collapsed");
    expect(ctrl.getFoldState(8)).toBe("collapsed");

    // 5. Edit strictly after [4..6] (on line 10) -> [4..6] stays collapsed
    model.applyEdits([{ range: new Range(10, 2, 10, 2), text: " // end" }]);
    expect(ctrl.getFoldState(4)).toBe("collapsed");

    // 6. Edit text inside collapsed region [4..6] (line 5) -> auto-unfolds [4..6], keeps [8..9] collapsed
    model.applyEdits([{ range: new Range(5, 3, 5, 14), text: "const x = 99" }]);
    expect(ctrl.getFoldState(4)).toBe("expanded");
    expect(ctrl.getFoldState(8)).toBe("collapsed");

    // 7. EOL change does not affect folding state; edits in CRLF mode count \r\n newlines accurately
    model.setEOL(EndOfLineSequence.CRLF);
    expect(ctrl.getFoldState(8)).toBe("collapsed");
    model.applyEdits([
      { range: new Range(1, 1, 1, 1), text: "const crlf = 1;\r\n" },
    ]);
    expect(ctrl.getFoldState(9)).toBe("collapsed");

    // 8. Flush via setValue resets regions and clears collapsed state
    model.setValue("x\n  y\nz");
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 1, endLineNumber: 2, isCollapsed: false, level: 1 },
    ]);

    ctrl.dispose();
  });

  it("tracks complex edits with custom FoldingRangeProvider (multi-edit, split header, partial/full deletion, flush)", async () => {
    const lines = [
      "line 1",
      "line 2",
      "line 3",
      "line 4",
      "line 5",
      "line 6",
      "line 7",
      "line 8",
      "line 9",
      "line 10",
    ];
    const model = new TextModel(lines.join("\n"));
    let providerCalls = 0;
    const provider: FoldingRangeProvider = {
      provideFoldingRanges: () => {
        providerCalls++;
        return [
          { start: 2, end: 5 },
          { start: 7, end: 9 },
        ];
      },
    };

    const ctrl = new FoldingController(model, { provider });
    expect(providerCalls).toBe(1);
    ctrl.foldAll();

    // Multi-edit batch: insert 1 line at line 1 and 2 lines at line 6 (also exercises lone \r newline counting)
    model.applyEdits([
      { range: new Range(1, 1, 1, 1), text: "top\n" },
      { range: new Range(6, 1, 6, 1), text: "mid1\rmid2\n" },
    ]);
    // Provider was NOT re-queried on edit; regions tracked synchronously!
    expect(providerCalls).toBe(1);
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 3, endLineNumber: 6, isCollapsed: true, level: 1 },
      { startLineNumber: 10, endLineNumber: 12, isCollapsed: true, level: 1 },
    ]);

    // Split header line 3 mid-line -> expands end and auto-unfolds [3..6] -> [3..7]
    model.applyEdits([{ range: new Range(3, 4, 3, 4), text: "\nsplit" }]);
    expect(ctrl.getRegionAtLine(3)).toEqual({
      startLineNumber: 3,
      endLineNumber: 7,
      isCollapsed: false,
      level: 1,
    });

    // Edit overlapping before rStart (line 2) into interior (line 4) -> shifts & unfolds
    ctrl.fold(3);
    model.applyEdits([{ range: new Range(2, 1, 4, 3), text: "merged" }]);
    expect(ctrl.getRegionAtLine(2)).toEqual({
      startLineNumber: 2,
      endLineNumber: 5,
      isCollapsed: false,
      level: 1,
    });

    // Edit starting in interior (line 5, col 1) extending past rEnd (line 6) -> trims end to line 4
    ctrl.fold(2);
    model.applyEdits([{ range: new Range(5, 1, 6, 3), text: "" }]);
    expect(ctrl.getRegionAtLine(2)).toEqual({
      startLineNumber: 2,
      endLineNumber: 4,
      isCollapsed: false,
      level: 1,
    });

    // Edit starting in interior (line 3, col 3 > 1) extending past rEnd (line 5) -> trims end to line 3
    ctrl.fold(2);
    model.applyEdits([{ range: new Range(3, 3, 5, 1), text: "" }]);
    expect(ctrl.getRegionAtLine(2)).toEqual({
      startLineNumber: 2,
      endLineNumber: 3,
      isCollapsed: false,
      level: 1,
    });

    // Edit starting at interior line 3 col 1 past rEnd collapses region to <= 1 line -> dropped!
    model.applyEdits([{ range: new Range(3, 1, 4, 2), text: "" }]);
    expect(ctrl.getRegionAtLine(2)).toBeNull();

    // Remaining region is still tracked; test deleting from before start past end drops it
    const remaining = ctrl.getRegions()[0];
    expect(remaining).toBeDefined();
    model.applyEdits([
      {
        range: new Range(
          remaining.startLineNumber - 1,
          1,
          remaining.endLineNumber + 1,
          1,
        ),
        text: "",
      },
    ]);
    expect(ctrl.getRegions()).toEqual([]);

    // Test edit deleting from rStart past rEnd drops region, and interior collapse-to-empty drops region
    model.setValue("1\n2\n3\n4\n5\n6\n7\n8");
    expect(ctrl.getRegions().length).toBe(2); // flush triggered sync provider refresh!
    // Delete from rStart (2) past rEnd (5) -> drops [2..5]
    model.applyEdits([{ range: new Range(2, 1, 6, 1), text: "" }]);
    expect(ctrl.getRegions().length).toBe(1);
    const last = ctrl.getRegions()[0];
    // Delete all interior lines of remaining region -> drops it
    model.applyEdits([
      {
        range: new Range(last.startLineNumber, 1, last.endLineNumber, 2),
        text: "collapsed",
      },
    ]);
    expect(ctrl.getRegions()).toEqual([]);

    // No-op edit when regions are already empty does not emit
    let emitted = 0;
    ctrl.onDidChangeFolding(() => {
      emitted++;
    });
    model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "x" }]);
    expect(emitted).toBe(0);

    // Flush with async provider clears old regions immediately then populates new ones
    const flushDeferred = createDeferred<readonly FoldingRange[]>();
    ctrl.setProvider({
      provideFoldingRanges: () => flushDeferred.promise,
    });
    flushDeferred.resolve([{ start: 1, end: 2 }]);
    await Promise.resolve();
    await Promise.resolve();

    const flushDeferred2 = createDeferred<readonly FoldingRange[]>();
    ctrl.setProvider({
      provideFoldingRanges: () => flushDeferred2.promise,
    });
    model.setValue("a\nb\nc\nd");
    expect(ctrl.getRegions()).toEqual([]);
    flushDeferred2.resolve([{ start: 1, end: 3 }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getRegions()).toEqual([
      { startLineNumber: 1, endLineNumber: 3, isCollapsed: false, level: 1 },
    ]);

    ctrl.dispose();
  });

  it("becomes a safe no-op after dispose and is idempotent", async () => {
    const model = new TextModel("a\n  b\n  c");
    const ctrl = new FoldingController(model);

    let fired = 0;
    ctrl.onDidChangeFolding(() => {
      fired++;
    });

    ctrl.dispose();
    ctrl.dispose(); // idempotent

    expect(ctrl.getRegions()).toEqual([]);
    expect(ctrl.getHiddenRanges()).toEqual([]);
    expect(ctrl.fold(1)).toBe(false);
    expect(ctrl.unfold(1)).toBe(false);
    expect(ctrl.toggleFold(1)).toBe(false);
    expect(ctrl.unfoldIfHidden(2)).toBe(false);
    ctrl.foldAll();
    ctrl.unfoldAll();
    ctrl.foldLevel(1);
    ctrl.foldAllBlockComments();
    ctrl.foldAllMarkerRegions();
    ctrl.setProvider(null);
    await ctrl.refresh();

    model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "x\n" }]);
    expect(fired).toBe(0);
  });
});
