import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_OPTIONS,
  diffComputedOptions,
  mergeEditorOptions,
  resolveEditorOptions,
  type IEditorOptions,
} from "../src/editor/options.js";

describe("editor options", () => {
  describe("resolveEditorOptions defaults", () => {
    it("produces complete deterministic defaults matching DEFAULT_EDITOR_OPTIONS", () => {
      const opts = resolveEditorOptions();
      expect(opts).toEqual(DEFAULT_EDITOR_OPTIONS);

      expect(opts.readOnly).toBe(false);
      expect(opts.readOnlyMessage).toBe("Cannot edit in read-only editor");
      expect(opts.lineNumbers).toBe("on");
      expect(opts.lineNumbersMinChars).toBe(5);
      expect(opts.lineDecorationsWidth).toBe(10);
      expect(opts.glyphMargin).toBe(false);
      expect(opts.folding).toBe(true);
      expect(opts.showFoldingControls).toBe("mouseover");
      expect(opts.rulers).toEqual([]);
      expect(opts.renderWhitespace).toBe("selection");
      expect(opts.renderControlCharacters).toBe(false);
      expect(opts.renderLineHighlight).toBe("line");
      expect(opts.wordWrap).toBe("off");
      expect(opts.wordWrapColumn).toBe(80);
      expect(opts.wrappingIndent).toBe("same");
      expect(opts.tabSize).toBe(4);
      expect(opts.insertSpaces).toBe(true);
      expect(opts.detectIndentation).toBe(true);
      expect(opts.trimAutoWhitespace).toBe(true);

      expect(opts.fontInfo.fontFamily).toBe(DEFAULT_EDITOR_FONT_FAMILY);
      expect(opts.fontInfo.fontSize).toBe(14);
      expect(opts.fontInfo.lineHeight).toBe(19);
      expect(opts.fontInfo.letterSpacing).toBe(0);
      expect(opts.fontInfo.typicalHalfwidthCharacterWidth).toBeCloseTo(8.4);
      expect(opts.fontInfo.typicalFullwidthCharacterWidth).toBeCloseTo(16.8);
      expect(opts.fontInfo.spaceWidth).toBeCloseTo(8.4);

      expect(opts.cursorStyle).toBe("line");
      expect(opts.cursorBlinking).toBe("blink");
      expect(opts.cursorWidth).toBe(2);
      expect(opts.cursorSmoothCaretAnimation).toBe("off");

      expect(opts.minimap).toEqual({
        enabled: true,
        autohide: false,
        side: "right",
        size: "proportional",
        showSlider: "mouseover",
        renderCharacters: true,
        maxColumn: 120,
        scale: 1,
      });

      expect(opts.scrollbar).toEqual({
        vertical: "auto",
        horizontal: "auto",
        verticalScrollbarSize: 14,
        horizontalScrollbarSize: 10,
        alwaysConsumeMouseWheel: true,
        useShadows: true,
      });

      expect(opts.scrollBeyondLastLine).toBe(true);
      expect(opts.scrollBeyondLastColumn).toBe(5);
      expect(opts.smoothScrolling).toBe(false);
      expect(opts.mouseWheelScrollSensitivity).toBe(1);

      expect(opts.stickyScroll).toEqual({
        enabled: false,
        maxLineCount: 5,
      });

      expect(opts.guides).toEqual({
        indentation: true,
        bracketPairs: false,
        bracketPairsHorizontal: "active",
        highlightActiveIndentation: true,
        highlightActiveBracketPair: true,
      });

      expect(opts.bracketPairColorization).toEqual({
        enabled: true,
        independentColorPoolPerBracketType: false,
      });

      expect(opts.matchBrackets).toBe("always");
      expect(opts.autoClosingBrackets).toBe("languageDefined");
      expect(opts.autoClosingQuotes).toBe("languageDefined");
      expect(opts.autoClosingDelete).toBe("auto");
      expect(opts.autoClosingOvertype).toBe("auto");
      expect(opts.autoSurround).toBe("languageDefined");
      expect(opts.autoIndent).toBe("full");
      expect(opts.formatOnType).toBe(false);
      expect(opts.formatOnPaste).toBe(false);
      expect(opts.quickSuggestions).toEqual({
        other: true,
        comments: false,
        strings: false,
      });
      expect(opts.suggestOnTriggerCharacters).toBe(true);
      expect(opts.acceptSuggestionOnEnter).toBe("on");
      expect(opts.parameterHints).toEqual({ enabled: true, cycle: true });
      expect(opts.hover).toEqual({ enabled: true, delay: 300, sticky: true });
      expect(opts.codeLens).toBe(true);
      expect(opts.inlayHints).toEqual({
        enabled: "on",
        fontSize: 13,
        fontFamily: DEFAULT_EDITOR_FONT_FAMILY,
        padding: false,
      });
      expect(opts.lightbulb).toEqual({ enabled: "on" });
      expect(opts.find).toEqual({
        seedSearchStringFromSelection: "always",
        autoFindInSelection: "never",
        addExtraSpaceOnTop: true,
        loop: true,
      });
      expect(opts.accessibilitySupport).toBe("auto");
      expect(opts.ariaLabel).toBe("Editor content");
      expect(opts.automaticLayout).toBe(false);
      expect(opts.fixedOverflowWidgets).toBe(false);
      expect(opts.padding).toEqual({ top: 0, bottom: 0 });
      expect(opts.overviewRulerLanes).toBe(3);
      expect(opts.wordSeparators).toBe("`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?");
      expect(opts.multiCursorModifier).toBe("alt");
      expect(opts.columnSelection).toBe(false);
      expect(opts.semanticHighlighting).toBe(true);
    });
  });

  describe("overrides, clamping, and invalid/NaN values", () => {
    it("applies custom values across all top-level and nested options", () => {
      const formatter = (n: number): string => `L${n}`;
      const opts = resolveEditorOptions({
        readOnly: true,
        readOnlyMessage: "Locked",
        lineNumbers: formatter,
        lineNumbersMinChars: 8,
        lineDecorationsWidth: 24,
        glyphMargin: true,
        folding: false,
        showFoldingControls: "always",
        renderWhitespace: "all",
        renderControlCharacters: true,
        renderLineHighlight: "all",
        wordWrap: "bounded",
        wordWrapColumn: 100,
        wrappingIndent: "deepIndent",
        tabSize: 2,
        insertSpaces: false,
        detectIndentation: false,
        trimAutoWhitespace: false,
        fontFamily: "JetBrains Mono, monospace",
        fontSize: 16,
        lineHeight: 24,
        letterSpacing: 1.5,
        cursorStyle: "block",
        cursorBlinking: "smooth",
        cursorWidth: 4,
        cursorSmoothCaretAnimation: "on",
        minimap: {
          enabled: false,
          autohide: true,
          side: "left",
          size: "fit",
          showSlider: "always",
          renderCharacters: false,
          maxColumn: 80,
          scale: 2,
        },
        scrollbar: {
          vertical: "hidden",
          horizontal: "visible",
          verticalScrollbarSize: 18,
          horizontalScrollbarSize: 12,
          alwaysConsumeMouseWheel: false,
          useShadows: false,
        },
        scrollBeyondLastLine: false,
        scrollBeyondLastColumn: 10,
        smoothScrolling: true,
        mouseWheelScrollSensitivity: 2.5,
        stickyScroll: { enabled: true, maxLineCount: 8 },
        guides: {
          indentation: false,
          bracketPairs: "active",
          bracketPairsHorizontal: true,
          highlightActiveIndentation: false,
          highlightActiveBracketPair: false,
        },
        bracketPairColorization: {
          enabled: false,
          independentColorPoolPerBracketType: true,
        },
        matchBrackets: "near",
        autoClosingBrackets: "always",
        autoClosingQuotes: "never",
        autoClosingDelete: "always",
        autoClosingOvertype: "never",
        autoSurround: "brackets",
        autoIndent: "brackets",
        formatOnType: true,
        formatOnPaste: true,
        suggestOnTriggerCharacters: false,
        acceptSuggestionOnEnter: "smart",
        parameterHints: { enabled: false, cycle: false },
        hover: { enabled: false, delay: 500, sticky: false },
        codeLens: false,
        inlayHints: {
          enabled: "offUnlessPressed",
          fontSize: 12,
          fontFamily: "Fira Code",
          padding: true,
        },
        lightbulb: { enabled: "onCode" },
        find: {
          seedSearchStringFromSelection: "selection",
          autoFindInSelection: "multiline",
          addExtraSpaceOnTop: false,
          loop: false,
        },
        accessibilitySupport: "on",
        ariaLabel: "Code buffer",
        automaticLayout: true,
        fixedOverflowWidgets: true,
        padding: { top: 16, bottom: 32 },
        overviewRulerLanes: 2,
        wordSeparators: " .",
        multiCursorModifier: "ctrlCmd",
        columnSelection: true,
        semanticHighlighting: false,
      });

      expect(opts.readOnly).toBe(true);
      expect(opts.readOnlyMessage).toBe("Locked");
      expect(opts.lineNumbers).toBe(formatter);
      expect(opts.lineNumbersMinChars).toBe(8);
      expect(opts.lineDecorationsWidth).toBe(24);
      expect(opts.glyphMargin).toBe(true);
      expect(opts.folding).toBe(false);
      expect(opts.showFoldingControls).toBe("always");
      expect(opts.renderWhitespace).toBe("all");
      expect(opts.renderControlCharacters).toBe(true);
      expect(opts.renderLineHighlight).toBe("all");
      expect(opts.wordWrap).toBe("bounded");
      expect(opts.wordWrapColumn).toBe(100);
      expect(opts.wrappingIndent).toBe("deepIndent");
      expect(opts.tabSize).toBe(2);
      expect(opts.insertSpaces).toBe(false);
      expect(opts.detectIndentation).toBe(false);
      expect(opts.trimAutoWhitespace).toBe(false);
      expect(opts.fontInfo.fontFamily).toBe("JetBrains Mono, monospace");
      expect(opts.fontInfo.fontSize).toBe(16);
      expect(opts.fontInfo.lineHeight).toBe(24);
      expect(opts.fontInfo.letterSpacing).toBe(1.5);
      expect(opts.fontInfo.typicalHalfwidthCharacterWidth).toBeCloseTo(11.1);
      expect(opts.cursorStyle).toBe("block");
      expect(opts.cursorBlinking).toBe("smooth");
      expect(opts.cursorWidth).toBe(4);
      expect(opts.cursorSmoothCaretAnimation).toBe("on");
      expect(opts.minimap).toEqual({
        enabled: false,
        autohide: true,
        side: "left",
        size: "fit",
        showSlider: "always",
        renderCharacters: false,
        maxColumn: 80,
        scale: 2,
      });
      expect(opts.scrollbar).toEqual({
        vertical: "hidden",
        horizontal: "visible",
        verticalScrollbarSize: 18,
        horizontalScrollbarSize: 12,
        alwaysConsumeMouseWheel: false,
        useShadows: false,
      });
      expect(opts.scrollBeyondLastLine).toBe(false);
      expect(opts.scrollBeyondLastColumn).toBe(10);
      expect(opts.smoothScrolling).toBe(true);
      expect(opts.mouseWheelScrollSensitivity).toBe(2.5);
      expect(opts.stickyScroll).toEqual({ enabled: true, maxLineCount: 8 });
      expect(opts.guides).toEqual({
        indentation: false,
        bracketPairs: "active",
        bracketPairsHorizontal: true,
        highlightActiveIndentation: false,
        highlightActiveBracketPair: false,
      });
      expect(opts.bracketPairColorization).toEqual({
        enabled: false,
        independentColorPoolPerBracketType: true,
      });
      expect(opts.matchBrackets).toBe("near");
      expect(opts.autoClosingBrackets).toBe("always");
      expect(opts.autoClosingQuotes).toBe("never");
      expect(opts.autoClosingDelete).toBe("always");
      expect(opts.autoClosingOvertype).toBe("never");
      expect(opts.autoSurround).toBe("brackets");
      expect(opts.autoIndent).toBe("brackets");
      expect(opts.formatOnType).toBe(true);
      expect(opts.formatOnPaste).toBe(true);
      expect(opts.suggestOnTriggerCharacters).toBe(false);
      expect(opts.acceptSuggestionOnEnter).toBe("smart");
      expect(opts.parameterHints).toEqual({ enabled: false, cycle: false });
      expect(opts.hover).toEqual({ enabled: false, delay: 500, sticky: false });
      expect(opts.codeLens).toBe(false);
      expect(opts.inlayHints).toEqual({
        enabled: "offUnlessPressed",
        fontSize: 12,
        fontFamily: "Fira Code",
        padding: true,
      });
      expect(opts.lightbulb).toEqual({ enabled: "onCode" });
      expect(opts.find).toEqual({
        seedSearchStringFromSelection: "selection",
        autoFindInSelection: "multiline",
        addExtraSpaceOnTop: false,
        loop: false,
      });
      expect(opts.accessibilitySupport).toBe("on");
      expect(opts.ariaLabel).toBe("Code buffer");
      expect(opts.automaticLayout).toBe(true);
      expect(opts.fixedOverflowWidgets).toBe(true);
      expect(opts.padding).toEqual({ top: 16, bottom: 32 });
      expect(opts.overviewRulerLanes).toBe(2);
      expect(opts.wordSeparators).toBe(" .");
      expect(opts.multiCursorModifier).toBe("ctrlCmd");
      expect(opts.columnSelection).toBe(true);
      expect(opts.semanticHighlighting).toBe(false);
    });

    it("clamps numeric bounds and falls back on NaN/Infinity", () => {
      const low = resolveEditorOptions({
        fontFamily: "   ",
        fontSize: 1,
        lineHeight: 2,
        letterSpacing: -50,
        lineNumbersMinChars: -3,
        lineDecorationsWidth: -10,
        wordWrapColumn: 0,
        tabSize: 0,
        cursorWidth: 0,
        minimap: { maxColumn: 1, scale: 0 },
        scrollbar: { verticalScrollbarSize: -5, horizontalScrollbarSize: -1 },
        scrollBeyondLastColumn: -5,
        mouseWheelScrollSensitivity: -2,
        stickyScroll: { maxLineCount: 0 },
        hover: { delay: -100 },
        inlayHints: { fontSize: 2 },
        padding: { top: -10, bottom: -20 },
        overviewRulerLanes: -1,
      });

      expect(low.fontInfo.fontFamily).toBe(DEFAULT_EDITOR_FONT_FAMILY);
      expect(low.fontInfo.fontSize).toBe(6);
      expect(low.fontInfo.lineHeight).toBe(6); // clamped to at least fontSize
      expect(low.fontInfo.letterSpacing).toBe(-5);
      // 6 * 0.6 + (-5) = -1.4 -> clamped to 1
      expect(low.fontInfo.typicalHalfwidthCharacterWidth).toBe(1);
      expect(low.lineNumbersMinChars).toBe(1);
      expect(low.lineDecorationsWidth).toBe(0);
      expect(low.wordWrapColumn).toBe(1);
      expect(low.tabSize).toBe(1);
      expect(low.cursorWidth).toBe(1);
      expect(low.minimap.maxColumn).toBe(10);
      expect(low.minimap.scale).toBe(1);
      expect(low.scrollbar.verticalScrollbarSize).toBe(0);
      expect(low.scrollbar.horizontalScrollbarSize).toBe(0);
      expect(low.scrollBeyondLastColumn).toBe(0);
      expect(low.mouseWheelScrollSensitivity).toBe(0.1);
      expect(low.stickyScroll.maxLineCount).toBe(1);
      expect(low.hover.delay).toBe(0);
      expect(low.inlayHints.fontSize).toBe(6);
      expect(low.padding).toEqual({ top: 0, bottom: 0 });
      expect(low.overviewRulerLanes).toBe(0);

      const high = resolveEditorOptions({
        fontSize: 500,
        lineHeight: 0,
        letterSpacing: 100,
        lineNumbersMinChars: 99,
        lineDecorationsWidth: 999,
        wordWrapColumn: 99999,
        tabSize: 128,
        cursorWidth: 99,
        minimap: { maxColumn: 9999, scale: 9 },
        scrollbar: {
          verticalScrollbarSize: 100,
          horizontalScrollbarSize: 100,
        },
        scrollBeyondLastColumn: 999,
        mouseWheelScrollSensitivity: 999,
        stickyScroll: { maxLineCount: 999 },
        hover: { delay: 99999 },
        inlayHints: { fontSize: 999 },
        padding: { top: 9999, bottom: 9999 },
        overviewRulerLanes: 10,
      });

      expect(high.fontInfo.fontSize).toBe(100);
      expect(high.fontInfo.lineHeight).toBe(135);
      expect(high.fontInfo.letterSpacing).toBe(20);
      expect(high.lineNumbersMinChars).toBe(20);
      expect(high.lineDecorationsWidth).toBe(100);
      expect(high.wordWrapColumn).toBe(10000);
      expect(high.tabSize).toBe(32);
      expect(high.cursorWidth).toBe(20);
      expect(high.minimap.maxColumn).toBe(500);
      expect(high.minimap.scale).toBe(3);
      expect(high.scrollbar.verticalScrollbarSize).toBe(40);
      expect(high.scrollbar.horizontalScrollbarSize).toBe(40);
      expect(high.scrollBeyondLastColumn).toBe(100);
      expect(high.mouseWheelScrollSensitivity).toBe(20);
      expect(high.stickyScroll.maxLineCount).toBe(20);
      expect(high.hover.delay).toBe(10000);
      expect(high.inlayHints.fontSize).toBe(100);
      expect(high.padding).toEqual({ top: 500, bottom: 500 });
      expect(high.overviewRulerLanes).toBe(3);

      const nonFinite = resolveEditorOptions({
        fontSize: Number.NaN,
        lineHeight: Number.POSITIVE_INFINITY,
        letterSpacing: Number.NaN,
        tabSize: Number.POSITIVE_INFINITY,
        mouseWheelScrollSensitivity: Number.NEGATIVE_INFINITY,
        inlayHints: { fontSize: Number.POSITIVE_INFINITY },
      });

      expect(nonFinite.fontInfo.fontSize).toBe(14);
      expect(nonFinite.fontInfo.lineHeight).toBe(19);
      expect(nonFinite.fontInfo.letterSpacing).toBe(0);
      expect(nonFinite.tabSize).toBe(4);
      expect(nonFinite.mouseWheelScrollSensitivity).toBe(1);
      // Infinity > 0 enters clampInt with fallback Math.max(6, fontSize - 2) = 12
      expect(nonFinite.inlayHints.fontSize).toBe(12);
    });

    it("derives default lineHeight and inlayHints.fontSize cleanly for small fontSize", () => {
      const small = resolveEditorOptions({ fontSize: 6 });
      // round(6 * 1.35) = 8, fontSize + 4 = 10 -> 10
      expect(small.fontInfo.lineHeight).toBe(10);
      // round(6 * 0.9) = 5 -> clamped to 6
      expect(small.inlayHints.fontSize).toBe(6);

      const zeroInlay = resolveEditorOptions({
        fontSize: 20,
        inlayHints: { fontSize: 0 },
      });
      expect(zeroInlay.inlayHints.fontSize).toBe(18);
    });
  });

  describe("quickSuggestions resolution", () => {
    it("supports boolean true/false and object forms with on/off/inline/boolean", () => {
      expect(
        resolveEditorOptions({ quickSuggestions: true }).quickSuggestions,
      ).toEqual({
        other: true,
        comments: true,
        strings: true,
      });

      expect(
        resolveEditorOptions({ quickSuggestions: false }).quickSuggestions,
      ).toEqual({
        other: false,
        comments: false,
        strings: false,
      });

      expect(
        resolveEditorOptions({
          quickSuggestions: {
            other: "off",
            comments: "on",
            strings: "inline",
          },
        }).quickSuggestions,
      ).toEqual({
        other: false,
        comments: true,
        strings: true,
      });

      expect(
        resolveEditorOptions({
          quickSuggestions: {
            comments: true,
          },
        }).quickSuggestions,
      ).toEqual({
        other: true,
        comments: true,
        strings: false,
      });
    });
  });

  describe("rulers resolution", () => {
    it("normalizes numeric and object rulers and filters invalid entries", () => {
      const opts = resolveEditorOptions({
        rulers: [
          80,
          119.6,
          0,
          -10,
          Number.NaN,
          Number.POSITIVE_INFINITY,
          { column: 100, color: "#ff0000" },
          { column: 72.4 },
          { column: 0, color: "#00ff00" },
          { column: Number.NaN, color: "#0000ff" },
        ],
      });

      expect(opts.rulers).toEqual([
        { column: 80, color: null },
        { column: 120, color: null },
        { column: 100, color: "#ff0000" },
        { column: 72, color: null },
      ]);

      expect(resolveEditorOptions({ rulers: [] }).rulers).toEqual([]);
    });
  });

  describe("mergeEditorOptions", () => {
    it("leaves absent nested objects undefined and deeply merges present ones", () => {
      const empty = mergeEditorOptions({}, { readOnly: true });
      expect(empty.readOnly).toBe(true);
      expect(empty.minimap).toBeUndefined();
      expect(empty.scrollbar).toBeUndefined();
      expect(empty.stickyScroll).toBeUndefined();
      expect(empty.guides).toBeUndefined();
      expect(empty.bracketPairColorization).toBeUndefined();
      expect(empty.parameterHints).toBeUndefined();
      expect(empty.hover).toBeUndefined();
      expect(empty.inlayHints).toBeUndefined();
      expect(empty.lightbulb).toBeUndefined();
      expect(empty.find).toBeUndefined();
      expect(empty.padding).toBeUndefined();

      const base: IEditorOptions = {
        fontSize: 14,
        minimap: { enabled: true, side: "left", maxColumn: 100 },
        scrollbar: { vertical: "visible", verticalScrollbarSize: 16 },
        stickyScroll: { enabled: true, maxLineCount: 4 },
        guides: { indentation: true, bracketPairs: true },
        bracketPairColorization: { enabled: true },
        parameterHints: { enabled: true, cycle: false },
        hover: { enabled: true, delay: 250 },
        inlayHints: { enabled: "on", padding: true },
        lightbulb: { enabled: "onCode" },
        find: { loop: false, addExtraSpaceOnTop: false },
        padding: { top: 8, bottom: 12 },
      };

      const update: IEditorOptions = {
        fontSize: 16,
        minimap: { side: "right" },
        scrollbar: { horizontal: "hidden" },
        stickyScroll: { maxLineCount: 7 },
        guides: { bracketPairs: "active" },
        bracketPairColorization: { independentColorPoolPerBracketType: true },
        parameterHints: { cycle: true },
        hover: { sticky: false },
        inlayHints: { fontSize: 11 },
        lightbulb: { enabled: "off" },
        find: { loop: true },
        padding: { bottom: 24 },
      };

      const merged = mergeEditorOptions(base, update);
      expect(merged.fontSize).toBe(16);
      expect(merged.minimap).toEqual({
        enabled: true,
        side: "right",
        maxColumn: 100,
      });
      expect(merged.scrollbar).toEqual({
        vertical: "visible",
        verticalScrollbarSize: 16,
        horizontal: "hidden",
      });
      expect(merged.stickyScroll).toEqual({ enabled: true, maxLineCount: 7 });
      expect(merged.guides).toEqual({
        indentation: true,
        bracketPairs: "active",
      });
      expect(merged.bracketPairColorization).toEqual({
        enabled: true,
        independentColorPoolPerBracketType: true,
      });
      expect(merged.parameterHints).toEqual({ enabled: true, cycle: true });
      expect(merged.hover).toEqual({
        enabled: true,
        delay: 250,
        sticky: false,
      });
      expect(merged.inlayHints).toEqual({
        enabled: "on",
        padding: true,
        fontSize: 11,
      });
      expect(merged.lightbulb).toEqual({ enabled: "off" });
      expect(merged.find).toEqual({
        loop: true,
        addExtraSpaceOnTop: false,
      });
      expect(merged.padding).toEqual({ top: 8, bottom: 24 });

      // Preserves base nested objects when update omits them.
      const onlyBase = mergeEditorOptions(base, { readOnly: true });
      expect(onlyBase.minimap).toEqual(base.minimap);
      expect(onlyBase.padding).toEqual(base.padding);

      // Applies update nested objects when base omits them.
      const onlyUpdate = mergeEditorOptions({ readOnly: false }, update);
      expect(onlyUpdate.minimap).toEqual(update.minimap);
      expect(onlyUpdate.padding).toEqual(update.padding);
    });
  });

  describe("diffComputedOptions", () => {
    it("returns empty list for identical snapshots and detects primitive, nested, and ruler diffs", () => {
      const a = resolveEditorOptions({
        rulers: [80, { column: 120, color: "#333" }],
      });
      const b = resolveEditorOptions({
        rulers: [80, { column: 120, color: "#333" }],
      });

      expect(diffComputedOptions(a, a)).toEqual([]);
      expect(diffComputedOptions(a, b)).toEqual([]);

      const changedPrimitives = resolveEditorOptions({
        readOnly: true,
        tabSize: 2,
        rulers: [80, { column: 120, color: "#333" }],
      });
      expect(diffComputedOptions(a, changedPrimitives).sort()).toEqual([
        "readOnly",
        "tabSize",
      ]);

      const changedNested = resolveEditorOptions({
        minimap: { enabled: false },
        padding: { top: 10 },
        quickSuggestions: false,
        rulers: [80, { column: 120, color: "#333" }],
      });
      expect(diffComputedOptions(a, changedNested).sort()).toEqual([
        "minimap",
        "padding",
        "quickSuggestions",
      ]);

      const changedRulerLength = resolveEditorOptions({
        rulers: [80],
      });
      expect(diffComputedOptions(a, changedRulerLength)).toEqual(["rulers"]);

      const changedRulerColumn = resolveEditorOptions({
        rulers: [80, { column: 100, color: "#333" }],
      });
      expect(diffComputedOptions(a, changedRulerColumn)).toEqual(["rulers"]);

      const changedRulerColor = resolveEditorOptions({
        rulers: [80, { column: 120, color: "#fff" }],
      });
      expect(diffComputedOptions(a, changedRulerColor)).toEqual(["rulers"]);

      const fnA = (n: number): string => String(n);
      const fnB = (n: number): string => `#${n}`;
      const withFnA = resolveEditorOptions({ lineNumbers: fnA });
      const withFnB = resolveEditorOptions({ lineNumbers: fnB });
      expect(diffComputedOptions(withFnA, withFnB)).toEqual(["lineNumbers"]);
    });
  });
});
