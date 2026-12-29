import { describe, expect, it } from "vitest";

import { resolveEditorOptions } from "../src/editor/options.js";
import { TextModel } from "../src/editor/text-model.js";
import { EndOfLineSequence, Position, Range } from "../src/editor/types.js";
import {
  ScrollType,
  ViewportManager,
  WordWrapLayout,
  type EditorLayoutInfo,
  type IScrollEvent,
} from "../src/editor/viewport.js";

describe("WordWrapLayout", () => {
  it("handles empty and short lines without wrapping", () => {
    const empty = WordWrapLayout.computeSegments("", 20, "same", 4, 3);
    expect(empty).toEqual([
      {
        modelLineNumber: 3,
        wrapIndex: 0,
        startColumn: 1,
        endColumn: 1,
        indentColumns: 0,
        text: "",
      },
    ]);

    const helper = new WordWrapLayout();
    const short = helper.computeSegments("hello world", 20, "same", 4, 2);
    expect(short).toEqual([
      {
        modelLineNumber: 2,
        wrapIndex: 0,
        startColumn: 1,
        endColumn: 12,
        indentColumns: 0,
        text: "hello world",
      },
    ]);
  });

  it("wraps at whitespace, hyphens, code punctuation, and CJK boundaries", () => {
    const ws = WordWrapLayout.computeSegments(
      "alpha beta gamma",
      11,
      "none",
      4,
    );
    expect(ws.map((s) => s.text)).toEqual(["alpha beta ", "gamma"]);
    expect(ws[0].startColumn).toBe(1);
    expect(ws[0].endColumn).toBe(12);
    expect(ws[1].startColumn).toBe(12);
    expect(ws[1].endColumn).toBe(17);

    const hyphen = WordWrapLayout.computeSegments("hello-world", 8, "none", 4);
    expect(hyphen.map((s) => s.text)).toEqual(["hello-", "world"]);

    const dotted = WordWrapLayout.computeSegments("foo.bar.baz", 6, "none", 4);
    expect(dotted.map((s) => s.text)).toEqual(["foo.", "bar.", "baz"]);

    const cjk = WordWrapLayout.computeSegments("abcdefgh世", 8, "none", 4);
    expect(cjk.map((s) => s.text)).toEqual(["abcdefgh", "世"]);

    const cjkRun = WordWrapLayout.computeSegments(
      "hello世界测试",
      7,
      "none",
      4,
    );
    expect(cjkRun.map((s) => s.text)).toEqual(["hello世界", "测试"]);
  });

  it("falls back to hard column breaks on long tokens and preserves leading whitespace", () => {
    const hard = WordWrapLayout.computeSegments(
      "abcdefghijklmno",
      6,
      "none",
      4,
    );
    expect(hard.map((s) => s.text)).toEqual(["abcdef", "ghijkl", "mno"]);

    // Leading spaces before an unbreakable token must not create a blank-only first segment.
    const leadingLong = WordWrapLayout.computeSegments(
      "    superlongword",
      10,
      "same",
      4,
    );
    expect(leadingLong[0].text).toBe("    superl");
    expect(leadingLong[0].indentColumns).toBe(0);
    expect(leadingLong[1].indentColumns).toBe(4);
    expect(leadingLong[1].text).toBe("ongwor");
    expect(leadingLong[2].text).toBe("d");
  });

  it("supports all 4 wrappingIndent modes and clamps indent so at least 1 char fits", () => {
    const line = "  alpha beta gamma";

    const noneSegs = WordWrapLayout.computeSegments(line, 10, "none", 4);
    expect(noneSegs[1].indentColumns).toBe(0);

    const sameSegs = WordWrapLayout.computeSegments(line, 10, "same", 4);
    expect(sameSegs[1].indentColumns).toBe(2);

    const indentSegs = WordWrapLayout.computeSegments(line, 10, "indent", 4);
    expect(indentSegs[1].indentColumns).toBe(6);

    const deepSegs = WordWrapLayout.computeSegments(line, 10, "deepIndent", 4);
    // raw = 2 + 8 = 10, clamped to wrapColumns - 1 = 9
    expect(deepSegs[1].indentColumns).toBe(9);
    expect(deepSegs.every((s) => s.text.length >= 1)).toBe(true);

    // Extreme narrow width = 1 and invalid/NaN wrapColumns/tabSize.
    const narrow = WordWrapLayout.computeSegments("\tab", 1, "deepIndent", 4);
    expect(narrow.map((s) => s.text)).toEqual(["\t", "a", "b"]);
    const fallback = WordWrapLayout.computeSegments(
      "abc",
      Number.NaN,
      "none",
      Number.NaN,
    );
    expect(fallback.map((s) => s.text)).toEqual(["a", "b", "c"]);
  });

  it("expands tabs accurately and never splits UTF-16 surrogate pairs", () => {
    // '\t' (4 cols) + "ab" (2 cols) + '\t' (2 cols -> col 8) + "cd" (2 cols -> col 10)
    const tabbed = WordWrapLayout.computeSegments("\tab\tcd", 8, "same", 4);
    expect(tabbed.map((s) => s.text)).toEqual(["\tab\t", "cd"]);
    expect(tabbed[1].indentColumns).toBe(4);

    // Emoji surrogate pair (2 UTF-16 code units, 1 visual column).
    const emoji = WordWrapLayout.computeSegments("ab😀cd", 3, "none", 4);
    expect(emoji.map((s) => s.text)).toEqual(["ab😀", "cd"]);
    expect(emoji[0].startColumn).toBe(1);
    expect(emoji[0].endColumn).toBe(5);
    expect(emoji[1].startColumn).toBe(5);
    expect(emoji[1].endColumn).toBe(7);

    // Visual column & pixel hit-testing with tabs and surrogate pairs.
    const vis = WordWrapLayout.computeVisualColumnInSegment(
      "\ta😀b",
      1,
      6,
      0,
      6,
      4,
    );
    // tab(4) + a(1) + emoji(1) + b(1) = 7
    expect(vis).toBe(7);

    const colBeforeTabMid = WordWrapLayout.computeColumnAtX(
      "\tab",
      1,
      4,
      0,
      true,
      15, // tab is 0..40px, midpoint 20px
      10,
      4,
    );
    expect(colBeforeTabMid).toBe(1);

    const colAfterTabMid = WordWrapLayout.computeColumnAtX(
      "\tab",
      1,
      4,
      0,
      true,
      25, // past midpoint 20px, before 'a' midpoint 45px
      10,
      4,
    );
    expect(colAfterTabMid).toBe(2);

    const colPastNonLast = WordWrapLayout.computeColumnAtX(
      "abcdef",
      1,
      4,
      0,
      false,
      999,
      10,
      4,
    );
    expect(colPastNonLast).toBe(3);

    const colOnEmoji = WordWrapLayout.computeColumnAtX(
      "😀x",
      1,
      4,
      0,
      true,
      12, // past emoji midpoint 5, before x midpoint 15
      10,
      4,
    );
    expect(colOnEmoji).toBe(3);

    // Past end of last segment returns endColumn; unpaired high surrogate doesn't crash.
    expect(
      WordWrapLayout.computeColumnAtX("abc", 1, 4, 0, true, 999, 10, 4),
    ).toBe(4);
    expect(
      WordWrapLayout.computeSegments("a\uD800b", 10, "none", 4)[0].text,
    ).toBe("a\uD800b");
    expect(
      WordWrapLayout.computeSegments("a\uD800", 10, "none", 4)[0].text,
    ).toBe("a\uD800");
  });
});

describe("ViewportManager", () => {
  describe("EditorLayoutInfo", () => {
    it("computes layout metrics across glyphMargin, lineNumbers, minimap, and scrollbar options", () => {
      const model = new TextModel("line 1\nline 2\nline 3");
      const opts = resolveEditorOptions({
        glyphMargin: false,
        lineNumbers: "on",
        minimap: { enabled: true, side: "right", maxColumn: 120, scale: 1 },
      });

      const vp = new ViewportManager(model, opts, 800, 600);
      const info = vp.getLayoutInfo();

      expect(info.width).toBe(800);
      expect(info.height).toBe(600);
      expect(info.glyphMarginLeft).toBe(0);
      expect(info.glyphMarginWidth).toBe(0);
      expect(info.lineNumbersLeft).toBe(0);
      expect(info.lineNumbersWidth).toBeGreaterThan(0);
      expect(info.decorationsLeft).toBe(info.lineNumbersWidth);
      expect(info.decorationsWidth).toBe(10);
      expect(info.contentLeft).toBe(
        info.decorationsLeft + info.decorationsWidth,
      );
      expect(info.verticalScrollbarWidth).toBe(14);
      expect(info.horizontalScrollbarHeight).toBe(10);
      expect(info.overviewRulerWidth).toBe(14);
      expect(info.overviewRulerLeft).toBe(800 - 14);
      expect(info.minimapWidth).toBe(120);
      expect(info.minimapLeft).toBe(800 - 14 - 120);
      expect(info.contentWidth).toBe(info.minimapLeft - info.contentLeft);
      expect(info.viewportColumn).toBe(
        Math.floor(
          info.contentWidth / opts.fontInfo.typicalHalfwidthCharacterWidth,
        ),
      );

      // Enable glyph margin and move minimap to left.
      const layoutEvents: EditorLayoutInfo[] = [];
      vp.onDidLayoutChange((e) => layoutEvents.push(e));

      vp.updateOptions(
        resolveEditorOptions({
          glyphMargin: true,
          lineNumbers: "relative",
          minimap: { enabled: true, side: "left", maxColumn: 100, scale: 1 },
        }),
      );
      expect(layoutEvents).toHaveLength(1);
      const leftInfo = vp.getLayoutInfo();
      expect(leftInfo.minimapLeft).toBe(0);
      expect(leftInfo.minimapWidth).toBe(100);
      expect(leftInfo.glyphMarginLeft).toBe(100);
      expect(leftInfo.glyphMarginWidth).toBeGreaterThanOrEqual(16);
      expect(leftInfo.lineNumbersLeft).toBe(
        leftInfo.glyphMarginLeft + leftInfo.glyphMarginWidth,
      );
      expect(leftInfo.contentLeft).toBe(
        leftInfo.decorationsLeft + leftInfo.decorationsWidth,
      );
      expect(leftInfo.contentWidth).toBe(
        800 - leftInfo.contentLeft - leftInfo.verticalScrollbarWidth,
      );

      // Disable lineNumbers, minimap, scrollbars, and overview ruler.
      vp.updateOptions(
        resolveEditorOptions({
          glyphMargin: false,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          overviewRulerLanes: 0,
        }),
      );
      const bare = vp.getLayoutInfo();
      expect(bare.glyphMarginWidth).toBe(0);
      expect(bare.lineNumbersWidth).toBe(0);
      expect(bare.decorationsWidth).toBe(0);
      expect(bare.minimapWidth).toBe(0);
      expect(bare.verticalScrollbarWidth).toBe(0);
      expect(bare.horizontalScrollbarHeight).toBe(0);
      expect(bare.overviewRulerWidth).toBe(0);
      expect(bare.contentLeft).toBe(0);
      expect(bare.contentWidth).toBe(800);

      // Custom lineNumbers function keeps line number width active.
      vp.updateOptions(
        resolveEditorOptions({
          lineNumbers: (n) => `:${n}`,
          minimap: { enabled: false },
        }),
      );
      expect(vp.getLayoutInfo().lineNumbersWidth).toBeGreaterThan(0);

      // Calling layout with identical dimensions does not fire onDidLayoutChange.
      const beforeCount = layoutEvents.length;
      vp.layout(800, 600);
      expect(layoutEvents.length).toBe(beforeCount);

      // Negative / NaN dimensions clamp cleanly to 0.
      const zeroInfo = vp.layout(Number.NaN, -50);
      expect(zeroInfo.width).toBe(0);
      expect(zeroInfo.height).toBe(0);
      expect(zeroInfo.viewportColumn).toBe(1);

      vp.dispose();
      model.dispose();
    });
  });

  describe("100k-line O(1) virtualization", () => {
    it("virtualizes 100,000 lines without scanning all lines and slices visible window accurately", () => {
      const lines = new Array<string>(100_000);
      for (let i = 0; i < 100_000; i++) {
        lines[i] = i === 50_000 ? "x".repeat(300) : `line ${i + 1}`;
      }
      const model = new TextModel(lines.join("\n"));
      const opts = resolveEditorOptions({
        lineHeight: 20,
        minimap: { enabled: false },
        wordWrap: "off",
      });

      const vp = new ViewportManager(model, opts, 800, 200);
      expect(vp.getTotalViewLineCount()).toBe(100_000);
      // 100,000 has 6 digits > default lineNumbersMinChars (5)
      expect(vp.getLayoutInfo().lineNumbersWidth).toBeGreaterThan(50);

      const topSlice = vp.getVisibleSlice(0);
      expect(topSlice.firstViewLine).toBe(1);
      expect(topSlice.lastViewLine).toBe(10);
      expect(topSlice.firstModelLine).toBe(1);
      expect(topSlice.lastModelLine).toBe(10);
      expect(topSlice.lines).toHaveLength(10);
      expect(topSlice.topOffsetPx).toBe(0);

      // Jump to line 50,001 (index 50_000, top = 50_000 * 20 = 1_000_000).
      vp.setScrollTop(1_000_005);
      expect(vp.getTopForLineNumber(50_001)).toBe(1_000_000);
      expect(vp.getLineNumberAtVerticalOffset(1_000_005)).toBe(50_001);

      const midSlice = vp.getVisibleSlice(2);
      expect(midSlice.firstViewLine).toBe(49_999);
      expect(midSlice.lastViewLine).toBe(50_013);
      expect(midSlice.lines).toHaveLength(15);
      expect(midSlice.topOffsetPx).toBe(49_998 * 20 - 1_000_005);

      // Observing the 300-char line at 50,001 expands scrollWidth lazily.
      expect(vp.getScrollWidth()).toBeGreaterThan(2000);

      // Editing a line in a 100k model updates observed width cleanly without full scan.
      model.applyEdits([
        { range: new Range(1, 1, 1, 1), text: "z".repeat(400) },
      ]);
      expect(vp.getScrollWidth()).toBeGreaterThan(3000);

      // Flush on a large model resets observed width cleanly.
      model.setValue(lines.join("\n"));
      expect(vp.getTotalViewLineCount()).toBe(100_000);

      vp.dispose();
      model.dispose();
    });
  });

  describe("hidden folded areas", () => {
    it("merges overlapping/adjacent ranges, projects in O(log H), and splits getVisibleRanges()", () => {
      const text = Array.from({ length: 20 }, (_, i) => `L${i + 1}`).join("\n");
      const model = new TextModel(text);
      const opts = resolveEditorOptions({
        lineHeight: 20,
        minimap: { enabled: false },
      });
      const vp = new ViewportManager(model, opts, 800, 200);

      // Unsorted, overlapping [3..5] + [5..7], adjacent [8..9], separate [13..15], invalid ignored.
      vp.setHiddenAreas([
        { startLineNumber: 13, endLineNumber: 15 },
        { startLineNumber: 5, endLineNumber: 7 },
        { startLineNumber: 3, endLineNumber: 5 },
        { startLineNumber: 8, endLineNumber: 9 },
        { startLineNumber: 10, endLineNumber: 5 }, // inverted -> ignored
        { startLineNumber: Number.NaN, endLineNumber: 2 }, // invalid -> ignored
      ]);

      // Hidden: [3..9] (7 lines) and [13..15] (3 lines) -> 10 hidden, 10 visible:
      // Visible model lines: 1, 2, 10, 11, 12, 16, 17, 18, 19, 20
      expect(vp.getTotalViewLineCount()).toBe(10);

      const slice = vp.getVisibleSlice(0);
      expect(slice.lines.map((l) => l.modelLineNumber)).toEqual([
        1, 2, 10, 11, 12, 16, 17, 18, 19, 20,
      ]);

      const ranges = vp.getVisibleRanges();
      expect(ranges).toEqual([
        new Range(1, 1, 2, 3),
        new Range(10, 1, 12, 4),
        new Range(16, 1, 20, 4),
      ]);

      // Querying hidden line projects to preceding fold header (line 2 for 3..9, line 12 for 13..15).
      expect(vp.getTopForLineNumber(1)).toBe(0);
      expect(vp.getTopForLineNumber(2)).toBe(20);
      expect(vp.getTopForLineNumber(6)).toBe(20); // hidden -> header line 2
      expect(vp.getTopForLineNumber(10)).toBe(40);
      expect(vp.getTopForLineNumber(14)).toBe(80); // hidden -> header line 12
      expect(vp.getTopForLineNumber(16)).toBe(100);

      const hiddenPosCoords = vp.getCoordinatesForPosition({
        lineNumber: 6,
        column: 2,
      });
      expect(hiddenPosCoords.top).toBe(20);

      // Hidden range starting at line 1 projects to first visible line.
      vp.setHiddenAreas([{ startLineNumber: 1, endLineNumber: 3 }]);
      expect(vp.getTotalViewLineCount()).toBe(17);
      expect(vp.getTopForLineNumber(1)).toBe(0);
      expect(vp.getLineNumberAtVerticalOffset(0)).toBe(4);

      // Model content shrinking re-clamps hidden ranges cleanly.
      model.setValue("a\nb\nc\nd\ne");
      expect(vp.getTotalViewLineCount()).toBe(2);

      // Hiding all lines is handled safely without throwing.
      vp.setHiddenAreas([{ startLineNumber: 1, endLineNumber: 5 }]);
      expect(vp.getTotalViewLineCount()).toBe(0);
      expect(vp.getVisibleSlice().lines).toEqual([]);
      expect(vp.getVisibleRanges()).toEqual([]);
      expect(vp.getTopForLineNumber(1)).toBe(0);
      expect(vp.getLineNumberAtVerticalOffset(0)).toBe(1);
      expect(vp.getPositionAtCoordinates(50, 10)).toEqual(new Position(1, 1));
      expect(
        vp.getCoordinatesForPosition({ lineNumber: 1, column: 1 }).top,
      ).toBe(0);
      vp.revealPosition({ lineNumber: 1, column: 1 });
      vp.revealPositionInCenter({ lineNumber: 1, column: 1 });
      vp.revealRange(new Range(1, 1, 1, 1));
      vp.revealRangeInCenter(new Range(1, 1, 1, 1));

      vp.dispose();
      model.dispose();
    });
  });

  describe("wordWrap modes and incremental edits", () => {
    it("supports wordWrap off, on, wordWrapColumn, and bounded with edits and hidden areas", () => {
      const model = new TextModel(
        [
          "short",
          "  alpha beta gamma delta epsilon",
          "1234567890123456789012345",
          "tail",
        ].join("\n"),
      );

      const opts = resolveEditorOptions({
        fontSize: 10, // charWidth = 6
        lineHeight: 20,
        lineNumbers: "off",
        lineDecorationsWidth: 0,
        minimap: { enabled: false },
        scrollbar: { vertical: "hidden", horizontal: "hidden" },
        wordWrap: "wordWrapColumn",
        wordWrapColumn: 12,
        wrappingIndent: "same",
      });

      // width = 120 -> viewportColumn = 20, wordWrapColumn = 12
      const vp = new ViewportManager(model, opts, 120, 200);
      expect(vp.getTotalViewLineCount()).toBeGreaterThan(4);
      // In wordWrapColumn mode with wrapCol 12 < viewportCol 20, scrollWidth equals contentWidth.
      expect(vp.getScrollWidth()).toBe(120);

      const slice = vp.getVisibleSlice(0);
      // Line 2 should produce multiple segments with continuation indent 2.
      const line2Segments = slice.lines.filter((l) => l.modelLineNumber === 2);
      expect(line2Segments.length).toBeGreaterThan(2);
      expect(line2Segments[0].wrapIndex).toBe(0);
      expect(line2Segments[0].indentColumns).toBe(0);
      expect(line2Segments[1].wrapIndex).toBe(1);
      expect(line2Segments[1].indentColumns).toBe(2);

      // Narrow width to 48px (viewportColumn = 8) in "wordWrapColumn" mode (wrapCol = 12 > 8):
      // horizontal scroll is still needed up to wrapCol + scrollBeyondLastColumn.
      vp.layout(48, 200);
      expect(vp.getScrollWidth()).toBeGreaterThan(48);

      // Switch to "bounded" -> min(viewportColumn=8, wordWrapColumn=12) = 8; no horizontal scroll.
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          wordWrap: "bounded",
          wordWrapColumn: 12,
          wrappingIndent: "indent",
        }),
      );
      const boundedCount = vp.getTotalViewLineCount();
      expect(boundedCount).toBeGreaterThan(4);
      expect(vp.getScrollWidth()).toBe(48);

      // Switch to "on" and widen layout -> fewer wrapped lines.
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          wordWrap: "on",
          wrappingIndent: "none",
        }),
      );
      expect(vp.getScrollWidth()).toBe(48);
      vp.layout(600, 200);
      expect(vp.getTotalViewLineCount()).toBe(4);

      // Narrow again so lines wrap, then test single-line edit and structural edit.
      vp.layout(60, 200); // viewportColumn = 10
      const beforeEdit = vp.getTotalViewLineCount();
      expect(beforeEdit).toBeGreaterThan(4);

      // Single-line edit (no newline): extend line 1 so it wraps.
      model.applyEdits([
        {
          range: new Range(1, 6, 1, 6),
          text: " extra words that cause wrapping",
        },
      ]);
      expect(vp.getTotalViewLineCount()).toBeGreaterThan(beforeEdit);

      // Multi-line edit (inserts newline): invalidates cached segments from changed line onward.
      const countBeforeNewline = vp.getTotalViewLineCount();
      model.applyEdits([
        { range: new Range(2, 1, 2, 1), text: "inserted line\n" },
      ]);
      expect(vp.getTotalViewLineCount()).toBeGreaterThan(countBeforeNewline);

      // EOL change (empty changes array) invalidates wrap cache cleanly.
      model.setEOL(EndOfLineSequence.CRLF);
      expect(vp.getTotalViewLineCount()).toBeGreaterThan(countBeforeNewline);

      // Combine word wrap with hidden areas.
      vp.setHiddenAreas([{ startLineNumber: 2, endLineNumber: 3 }]);
      const wrappedHiddenSlice = vp.getVisibleSlice(0);
      expect(
        wrappedHiddenSlice.lines.some(
          (l) => l.modelLineNumber === 2 || l.modelLineNumber === 3,
        ),
      ).toBe(false);
      // Querying position on hidden line while wrapped projects cleanly.
      expect(
        vp.getCoordinatesForPosition({ lineNumber: 2, column: 3 }).top,
      ).toBe(0);

      // Line count change causing layout change (digit count growth) while wordWrap="on".
      vp.setHiddenAreas([]);
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "on",
          lineNumbersMinChars: 1,
          minimap: { enabled: false },
          wordWrap: "on",
        }),
      );
      const manyLines = Array.from({ length: 12 }, (_, i) => `row ${i}`).join(
        "\n",
      );
      model.setValue(manyLines);
      expect(vp.getTotalViewLineCount()).toBeGreaterThanOrEqual(12);

      vp.dispose();
      model.dispose();
    });
  });

  describe("scrolling, clamping, and onDidScrollChange", () => {
    it("respects scrollBeyondLastLine, scrollBeyondLastColumn, padding, sensitivity, and events", () => {
      const model = new TextModel(
        Array.from({ length: 20 }, (_, i) =>
          i === 0 ? "x".repeat(200) : `line ${i + 1}`,
        ).join("\n"),
      );
      const opts = resolveEditorOptions({
        fontSize: 10, // charWidth = 6
        lineHeight: 20,
        lineNumbers: "off",
        lineDecorationsWidth: 0,
        minimap: { enabled: false },
        scrollbar: { vertical: "hidden", horizontal: "hidden" },
        scrollBeyondLastLine: true,
        scrollBeyondLastColumn: 5,
        mouseWheelScrollSensitivity: 2,
        padding: { top: 10, bottom: 15 },
      });

      const vp = new ViewportManager(model, opts, 300, 100);
      // linesHeight = 20 * 20 = 400; base = 10 + 400 + 15 = 425; beyond = 100 - 20 = 80 -> 505
      expect(vp.getScrollHeight()).toBe(505);
      // (200 + 5) * 6 = 1230
      expect(vp.getScrollWidth()).toBe(1230);

      const events: IScrollEvent[] = [];
      vp.onDidScrollChange((e) => events.push(e));

      vp.setScrollTop(50, ScrollType.Smooth);
      expect(vp.getScrollTop()).toBe(50);
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({
        scrollTop: 50,
        scrollLeft: 0,
        scrollWidth: 1230,
        scrollHeight: 505,
        scrollTopChanged: true,
        scrollLeftChanged: false,
        scrollWidthChanged: false,
        scrollHeightChanged: false,
      });

      // Setting identical scrollTop emits nothing.
      vp.setScrollTop(50);
      expect(events).toHaveLength(1);

      // Non-finite inputs are ignored.
      vp.setScrollTop(Number.NaN);
      vp.setScrollLeft(Number.POSITIVE_INFINITY);
      expect(vp.getScrollTop()).toBe(50);
      expect(vp.getScrollLeft()).toBe(0);

      // Clamps above maxScrollTop and below 0.
      vp.setScrollTop(99_999);
      expect(vp.getScrollTop()).toBe(505 - 100);
      vp.setScrollTop(-100);
      expect(vp.getScrollTop()).toBe(0);

      // Horizontal scroll + scrollBy with sensitivity 2.
      vp.setScrollLeft(20);
      expect(vp.getScrollLeft()).toBe(20);
      vp.scrollBy(15, 25);
      expect(vp.getScrollLeft()).toBe(50);
      expect(vp.getScrollTop()).toBe(50);
      vp.scrollBy(Number.NaN, Number.NaN);
      expect(vp.getScrollLeft()).toBe(50);
      expect(vp.getScrollTop()).toBe(50);

      // setScrollPosition atomic update (partial and full).
      const beforeAtomic = events.length;
      vp.setScrollPosition({ scrollTop: 100, scrollLeft: 80 });
      expect(events.length).toBe(beforeAtomic + 1);
      expect(events[events.length - 1].scrollTopChanged).toBe(true);
      expect(events[events.length - 1].scrollLeftChanged).toBe(true);
      vp.setScrollPosition({ scrollTop: 120 });
      expect(vp.getScrollTop()).toBe(120);
      expect(vp.getScrollLeft()).toBe(80);

      // Disable scrollBeyondLastLine -> scrollHeight shrinks and scrollTop clamps if needed.
      vp.setScrollTop(405);
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          scrollBeyondLastLine: false,
          padding: { top: 10, bottom: 15 },
        }),
      );
      expect(vp.getScrollHeight()).toBe(425);
      expect(vp.getScrollTop()).toBe(325);

      vp.dispose();
      model.dispose();
    });
  });

  describe("reveal methods", () => {
    it("reveals lines, positions, and ranges with minimal, center, outside-only, and near-top modes", () => {
      const lines = Array.from(
        { length: 100 },
        (_, i) =>
          `line-${String(i + 1).padStart(3, "0")}-${"abcdefghij".repeat(12)}`,
      );
      const model = new TextModel(lines.join("\n"));
      const opts = resolveEditorOptions({
        fontSize: 10, // charWidth = 6
        lineHeight: 20,
        lineNumbers: "off",
        lineDecorationsWidth: 0,
        minimap: { enabled: false },
        scrollbar: { vertical: "hidden", horizontal: "hidden" },
        scrollBeyondLastLine: false,
      });

      const vp = new ViewportManager(model, opts, 120, 100); // 5 lines tall, 20 cols wide

      // revealLine below viewport -> bottom aligns with line 20 (380..400 -> scrollTop = 300).
      vp.revealLine(20);
      expect(vp.getScrollTop()).toBe(300);

      // revealLine already inside viewport -> unchanged.
      vp.revealLine(18);
      expect(vp.getScrollTop()).toBe(300);

      // revealLine above viewport -> top aligns with line 5 (80).
      vp.revealLine(5);
      expect(vp.getScrollTop()).toBe(80);

      // revealLineInCenter: line 50 top=980, center=990 -> scrollTop = 990 - 50 = 940.
      vp.revealLineInCenter(50);
      expect(vp.getScrollTop()).toBe(940);

      // revealLineInCenterIfOutsideViewport: line 50 is visible -> no change.
      vp.revealLineInCenterIfOutsideViewport(50);
      expect(vp.getScrollTop()).toBe(940);

      // Line 10 is outside -> centers on line 10 (top=180, center=190 -> scrollTop = 140).
      vp.revealLineInCenterIfOutsideViewport(10);
      expect(vp.getScrollTop()).toBe(140);

      // revealLineNearTop: line 30 top=580, 20% of 100 = 20 -> scrollTop = 560.
      vp.revealLineNearTop(30);
      expect(vp.getScrollTop()).toBe(560);

      // revealPosition scrolls both vertically and horizontally.
      vp.revealPosition({ lineNumber: 40, column: 60 });
      expect(vp.getScrollTop()).toBe(40 * 20 - 100);
      // column 60 -> visualCol 59, right edge = 60 * 6 = 360 -> scrollLeft = 360 - 120 = 240.
      expect(vp.getScrollLeft()).toBe(240);

      // revealPosition back to column 2 scrolls left.
      vp.revealPosition({ lineNumber: 40, column: 2 });
      expect(vp.getScrollLeft()).toBe(6);

      // revealPositionInCenter centers vertically and ensures column visibility.
      vp.revealPositionInCenter({ lineNumber: 60, column: 80 });
      expect(vp.getScrollTop()).toBe(59 * 20 + 10 - 50);
      expect(vp.getScrollLeft()).toBe(80 * 6 - 120);

      // revealRange: single-line range wider than viewport aligns start column.
      vp.revealRange(new Range(70, 5, 70, 90));
      expect(vp.getScrollTop()).toBe(70 * 20 - 100);
      expect(vp.getScrollLeft()).toBe(4 * 6);

      // revealRange: multiline range fitting viewport (3 lines = 60px <= 100px).
      vp.revealRange(new Range(10, 1, 12, 10));
      expect(vp.getScrollTop()).toBe(9 * 20);

      // revealRange: multiline range taller than viewport (20 lines = 400px > 100px) -> aligns start.
      vp.revealRange(new Range(25, 1, 45, 5));
      expect(vp.getScrollTop()).toBe(24 * 20);

      // revealRangeInCenter: fitting range centers midpoint.
      vp.revealRangeInCenter(new Range(50, 1, 52, 5));
      // startTop = 980, endBottom = 1040, mid = 1010 -> scrollTop = 960
      expect(vp.getScrollTop()).toBe(960);

      // revealRangeInCenter: taller than viewport aligns start.
      vp.revealRangeInCenter(new Range(20, 1, 40, 5));
      expect(vp.getScrollTop()).toBe(19 * 20);

      vp.dispose();
      model.dispose();
    });
  });

  describe("coordinate <-> position conversion", () => {
    it("round-trips coordinates and positions with gutters, scroll, padding, tabs, and wrapping", () => {
      const model = new TextModel("hello world\n\tindented\nalpha beta gamma");
      const opts = resolveEditorOptions({
        fontSize: 10, // charWidth = 6
        lineHeight: 20,
        tabSize: 4,
        glyphMargin: true,
        lineNumbers: "on",
        minimap: { enabled: false },
        padding: { top: 8, bottom: 0 },
      });

      const vp = new ViewportManager(model, opts, 400, 200);
      const info = vp.getLayoutInfo();
      expect(info.contentLeft).toBeGreaterThan(0);

      // Line 1, col 5 ("o" at visualCol 4):
      const c1 = vp.getCoordinatesForPosition(new Position(1, 5));
      expect(c1.top).toBe(8);
      expect(c1.left).toBeCloseTo(info.contentLeft + 4 * 6);
      expect(c1.height).toBe(20);
      expect(vp.getPositionAtCoordinates(c1.left, c1.top + 5)).toEqual(
        new Position(1, 5),
      );

      // Line 2 starts with '\t' (4 visual cols): col 2 ('i') is at visualCol 4.
      const c2 = vp.getCoordinatesForPosition(new Position(2, 2));
      expect(c2.top).toBe(28);
      expect(c2.left).toBeCloseTo(info.contentLeft + 4 * 6);
      expect(vp.getPositionAtCoordinates(c2.left, c2.top + 5)).toEqual(
        new Position(2, 2),
      );

      // Clicking in the gutter (x < contentLeft) clamps to column 1.
      expect(vp.getPositionAtCoordinates(0, 10)).toEqual(new Position(1, 1));
      expect(vp.getPositionAtCoordinates(Number.NaN, Number.NaN)).toEqual(
        new Position(1, 1),
      );

      // With vertical scroll and wordWrap on:
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          tabSize: 4,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          wordWrap: "wordWrapColumn",
          wordWrapColumn: 8,
          wrappingIndent: "none",
        }),
      );
      // Line 3 ("alpha beta gamma") wraps into ["alpha ", "beta ", "gamma"].
      const cWrapped = vp.getCoordinatesForPosition(new Position(3, 8)); // 'e' in "beta "
      const roundTrip = vp.getPositionAtCoordinates(
        cWrapped.left,
        cWrapped.top + 5,
      );
      expect(roundTrip).toEqual(new Position(3, 8));

      vp.dispose();
      model.dispose();
    });
  });

  describe("view-zone height provider", () => {
    it("accounts for view zones before line 1 and after intermediate lines, including with wrap and folds", () => {
      const model = new TextModel("L1\nL2\nL3\nL4\nL5");
      const opts = resolveEditorOptions({
        lineHeight: 20,
        lineNumbers: "off",
        lineDecorationsWidth: 0,
        minimap: { enabled: false },
        scrollbar: { vertical: "hidden", horizontal: "hidden" },
        scrollBeyondLastLine: false,
      });

      const vp = new ViewportManager(model, opts, 300, 100);
      expect(vp.getScrollHeight()).toBe(100);

      // 15px zone above line 1 (afterLineNumber = 0) and 40px zone after line 2.
      vp.setViewZoneHeightProvider((afterLine) => {
        if (afterLine === 0) return 15;
        if (afterLine === 2) return 40;
        if (afterLine === 3) return -10; // negative clamped to 0
        if (afterLine === 4) return Number.NaN; // NaN clamped to 0
        return 0;
      });

      // Line 1: 15..35
      // Line 2: 35..55 (+ 40px zone = 55..95)
      // Line 3: 95..115
      // Line 4: 115..135
      // Line 5: 135..155
      expect(vp.getTopForLineNumber(1)).toBe(15);
      expect(vp.getTopForLineNumber(2)).toBe(35);
      expect(vp.getTopForLineNumber(3)).toBe(95);
      expect(vp.getTopForLineNumber(5)).toBe(135);
      expect(vp.getScrollHeight()).toBe(155);

      expect(vp.getLineNumberAtVerticalOffset(0)).toBe(1);
      expect(vp.getLineNumberAtVerticalOffset(20)).toBe(1);
      expect(vp.getLineNumberAtVerticalOffset(70)).toBe(2); // inside zone after line 2
      expect(vp.getLineNumberAtVerticalOffset(95)).toBe(3);
      expect(vp.getLineNumberAtVerticalOffset(150)).toBe(5);
      expect(vp.getLineNumberAtVerticalOffset(Number.NaN)).toBe(1);

      const slice = vp.getVisibleSlice(0);
      expect(slice.firstModelLine).toBe(1);
      expect(slice.lastModelLine).toBe(3);
      expect(slice.topOffsetPx).toBe(15);

      // Folding line 2 hides its attached view zone!
      vp.setHiddenAreas([{ startLineNumber: 2, endLineNumber: 2 }]);
      expect(vp.getTopForLineNumber(3)).toBe(35);
      expect(vp.getScrollHeight()).toBe(100); // max(viewportHeight=100, 15 + 4*20 = 95)

      // Works with word wrap enabled too.
      vp.setHiddenAreas([]);
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          scrollBeyondLastLine: false,
          wordWrap: "wordWrapColumn",
          wordWrapColumn: 1,
        }),
      );
      // Each 2-char line wraps into 2 view lines (40px each).
      // L1: 15..55, L2: 55..95 (+40 zone -> 135), L3: 135..175
      expect(vp.getTopForLineNumber(1)).toBe(15);
      expect(vp.getTopForLineNumber(2)).toBe(55);
      expect(vp.getTopForLineNumber(3)).toBe(135);

      // Clearing provider restores fast path.
      vp.setViewZoneHeightProvider(null);
      expect(vp.getTopForLineNumber(1)).toBe(0);
      expect(vp.getTopForLineNumber(2)).toBe(40);
      expect(vp.getTopForLineNumber(3)).toBe(80);

      // Zero-height viewport with overscan and view zones + model edits under view zones.
      vp.setViewZoneHeightProvider((afterLine) => (afterLine === 0 ? 12 : 0));
      model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "X" }]);
      expect(vp.getTopForLineNumber(1)).toBe(12);
      vp.layout(300, 0);
      expect(vp.getVisibleSlice(0).lines).toEqual([]);
      expect(vp.getVisibleSlice(1).lines.length).toBeGreaterThanOrEqual(1);
      vp.setHiddenAreas([{ startLineNumber: 1, endLineNumber: 5 }]);
      expect(vp.getTopForLineNumber(1)).toBe(12);
      vp.setHiddenAreas([]);
      vp.setViewZoneHeightProvider(null);
      expect(vp.getVisibleSlice(1).lines.length).toBeGreaterThanOrEqual(1);
      expect(vp.getVisibleSlice(Number.NaN).lines).toEqual([]);

      vp.dispose();
      model.dispose();
    });
  });

  describe("sticky scroll", () => {
    it("returns enclosing outer-to-inner scope lines up to maxLineCount and [] when disabled", () => {
      const model = new TextModel(
        Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n"),
      );
      const disabledOpts = resolveEditorOptions({
        lineHeight: 20,
        stickyScroll: { enabled: false, maxLineCount: 3 },
      });
      const vp = new ViewportManager(model, disabledOpts, 600, 200);

      vp.setStickyScopes([
        { startLineNumber: 10, endLineNumber: 18 },
        { startLineNumber: 2, endLineNumber: 30 },
        { startLineNumber: 5, endLineNumber: 25 },
        { startLineNumber: 5, endLineNumber: 20 }, // duplicate startLine
        { startLineNumber: 12, endLineNumber: 16 },
        { startLineNumber: 15, endLineNumber: 15 }, // invalid (end <= start)
        { startLineNumber: Number.NaN, endLineNumber: 10 }, // invalid
      ]);

      // Disabled -> always empty.
      vp.setScrollTop(13 * 20); // topVisibleLine = 14
      expect(vp.getStickyScrollLines()).toEqual([]);

      // Enable with maxLineCount = 3.
      vp.updateOptions(
        resolveEditorOptions({
          lineHeight: 20,
          stickyScroll: { enabled: true, maxLineCount: 3 },
        }),
      );

      // At topVisibleLine = 14: enclosing scopes are 2, 5, 10, 12 -> capped to 3: [2, 5, 10].
      expect(vp.getStickyScrollLines()).toEqual([2, 5, 10]);

      // Increase maxLineCount to 5 -> all 4 enclosing scopes.
      vp.updateOptions(
        resolveEditorOptions({
          lineHeight: 20,
          stickyScroll: { enabled: true, maxLineCount: 5 },
        }),
      );
      expect(vp.getStickyScrollLines()).toEqual([2, 5, 10, 12]);

      // Boundary: topVisibleLine = 2 (scrollTop = 20) -> startLine=2 is NOT < 2 -> [].
      vp.setScrollTop(20);
      expect(vp.getStickyScrollLines()).toEqual([]);

      // Boundary: topVisibleLine = 30 (scrollTop = 29 * 20) -> 2 < 30 <= 30 -> [2].
      vp.setScrollTop(29 * 20);
      expect(vp.getStickyScrollLines()).toEqual([2]);

      // Boundary: topVisibleLine = 31 (scrollTop = 30 * 20) -> 31 > 30 -> [].
      vp.setScrollTop(30 * 20);
      expect(vp.getStickyScrollLines()).toEqual([]);

      // Hidden scope header line is skipped (test multiple disjoint hidden ranges for binary search).
      vp.setScrollTop(13 * 20);
      vp.setHiddenAreas([
        { startLineNumber: 1, endLineNumber: 1 },
        { startLineNumber: 5, endLineNumber: 6 },
        { startLineNumber: 20, endLineNumber: 22 },
      ]);
      const stickyWithFolds = vp.getStickyScrollLines();
      expect(stickyWithFolds).toContain(2);
      expect(stickyWithFolds).toContain(10);
      expect(stickyWithFolds).not.toContain(5);

      // Reveal a hidden position exercises fold-header column fallback cleanly.
      vp.revealPosition({ lineNumber: 5, column: 3 });

      // All lines hidden -> [].
      vp.setHiddenAreas([{ startLineNumber: 1, endLineNumber: 40 }]);
      expect(vp.getStickyScrollLines()).toEqual([]);

      vp.dispose();
      model.dispose();
    });
  });

  describe("model swap and disposal", () => {
    it("switches models cleanly and becomes a safe no-op after dispose", () => {
      const modelA = new TextModel("a1\na2\na3\na4\na5\na6\na7\na8\na9\na10");
      const modelB = new TextModel(
        Array.from({ length: 1200 }, (_, i) => `b${i + 1}`).join("\n"),
      );
      const opts = resolveEditorOptions({
        lineHeight: 20,
        lineNumbersMinChars: 2,
        stickyScroll: { enabled: true, maxLineCount: 5 },
      });

      const vp = new ViewportManager(modelA, opts, 600, 100);
      vp.setHiddenAreas([{ startLineNumber: 2, endLineNumber: 4 }]);
      vp.setStickyScopes([{ startLineNumber: 1, endLineNumber: 10 }]);
      vp.setScrollTop(60);

      const layoutChanges: EditorLayoutInfo[] = [];
      const scrollChanges: IScrollEvent[] = [];
      vp.onDidLayoutChange((e) => layoutChanges.push(e));
      vp.onDidScrollChange((e) => scrollChanges.push(e));

      // Swapping to same model is a no-op.
      vp.setModel(modelA);
      expect(layoutChanges).toHaveLength(0);
      expect(scrollChanges).toHaveLength(0);

      // Swapping to modelB resets hidden areas, sticky scopes, scroll position, and updates layout.
      vp.setModel(modelB);
      expect(vp.getTotalViewLineCount()).toBe(1200);
      expect(vp.getScrollTop()).toBe(0);
      expect(vp.getStickyScrollLines()).toEqual([]);
      expect(layoutChanges.length).toBeGreaterThanOrEqual(1);
      expect(scrollChanges.length).toBeGreaterThanOrEqual(1);

      // Edits on detached modelA no longer affect viewport.
      const prevScrollEvents = scrollChanges.length;
      modelA.setValue("changed");
      expect(scrollChanges.length).toBe(prevScrollEvents);

      // Dispose is idempotent and silences further operations.
      vp.dispose();
      vp.dispose();

      const countAfterDispose = scrollChanges.length;
      vp.setScrollTop(100);
      vp.setScrollLeft(50);
      vp.setScrollPosition({ scrollTop: 200 });
      vp.scrollBy(10, 10);
      vp.layout(200, 200);
      vp.updateOptions(opts);
      vp.setHiddenAreas([{ startLineNumber: 1, endLineNumber: 5 }]);
      vp.setStickyScopes([{ startLineNumber: 1, endLineNumber: 5 }]);
      vp.setViewZoneHeightProvider(() => 20);
      vp.setModel(modelA);
      vp.revealLine(5);
      vp.revealLineInCenter(5);
      vp.revealLineInCenterIfOutsideViewport(5);
      vp.revealLineNearTop(5);
      vp.revealPosition({ lineNumber: 5, column: 1 });
      vp.revealPositionInCenter({ lineNumber: 5, column: 1 });
      vp.revealRange(new Range(1, 1, 5, 1));
      vp.revealRangeInCenter(new Range(1, 1, 5, 1));
      modelB.setValue("updated after dispose");
      expect(scrollChanges.length).toBe(countAfterDispose);

      modelA.dispose();
      modelB.dispose();
    });

    it("handles single-line models, tabSize updates, non-finite queries, and large wrapped observation", () => {
      const single = new TextModel("\t😀hello");
      const opts = resolveEditorOptions({
        fontSize: 10,
        lineHeight: 20,
        tabSize: 4,
        lineNumbers: "off",
        lineDecorationsWidth: 0,
        minimap: { enabled: false },
        scrollbar: { vertical: "hidden", horizontal: "hidden" },
        wordWrap: "off",
      });
      const vp = new ViewportManager(single, opts, 300, 100);
      expect(vp.getLineNumberAtVerticalOffset(0)).toBe(1);
      expect(vp.getLineNumberAtVerticalOffset(Number.NaN)).toBe(1);
      expect(vp.getTopForLineNumber(Number.NaN)).toBe(0);

      // Updating tabSize recomputes visual line width.
      const prevWidth = vp.getScrollWidth();
      vp.updateOptions(
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          tabSize: 32,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          wordWrap: "off",
        }),
      );
      expect(vp.getScrollWidth()).toBeGreaterThanOrEqual(prevWidth);

      // Already horizontally visible single-line range does not scroll horizontally.
      vp.revealRange(new Range(1, 1, 1, 3));
      expect(vp.getScrollLeft()).toBe(0);

      // Large model (> 2000 lines) with wordWrapColumn exercises multi-segment line observation dedup.
      const bigLines = Array.from({ length: 2100 }, (_, i) =>
        i === 0 ? "alpha beta gamma delta epsilon" : `r${i}`,
      );
      const bigModel = new TextModel(bigLines.join("\n"));
      const bigVp = new ViewportManager(
        bigModel,
        resolveEditorOptions({
          fontSize: 10,
          lineHeight: 20,
          lineNumbers: "off",
          lineDecorationsWidth: 0,
          minimap: { enabled: false },
          scrollbar: { vertical: "hidden", horizontal: "hidden" },
          wordWrap: "wordWrapColumn",
          wordWrapColumn: 10,
        }),
        200,
        100,
      );
      const bigSlice = bigVp.getVisibleSlice(0);
      expect(
        bigSlice.lines.filter((l) => l.modelLineNumber === 1).length,
      ).toBeGreaterThan(1);

      bigVp.dispose();
      bigModel.dispose();
      vp.dispose();
      single.dispose();
    });
  });
});
