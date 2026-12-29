import { describe, expect, it } from "vitest";

import {
  EDITOR_BASE_CSS,
  EditorDOMRenderer,
  buildEditorViewSnapshot,
  formatLineNumber,
  type EditorDOMDocumentLike,
  type EditorDOMElementLike,
  type EditorDOMHost,
  type EditorDOMStyleLike,
  type FoldGutterState,
  type RenderTokenSpan,
} from "../src/editor/view-renderer.js";
import type { IModelDecoration } from "../src/editor/decorations.js";
import { MinimapModel } from "../src/editor/minimap.js";
import { resolveEditorOptions } from "../src/editor/options.js";
import { TextModel } from "../src/editor/text-model.js";
import { OverviewRulerLane, Range, Selection } from "../src/editor/types.js";
import { ViewportManager } from "../src/editor/viewport.js";

// ---------------------------------------------------------------------------
// Minimal deterministic fake DOM implementation for EditorDOMRenderer tests
// ---------------------------------------------------------------------------

class FakeDOMElement implements EditorDOMElementLike {
  readonly tagName: string;
  textContent: string | null = "";
  className = "";
  readonly style: EditorDOMStyleLike;
  readonly attributes = new Map<string, string>();
  readonly childList: FakeDOMElement[] = [];
  parent: FakeDOMElement | null = null;
  ownerDocument?: FakeDOMDocument | null;
  value?: string;
  scrollTop?: number;
  scrollLeft?: number;
  readonly setPropertyCalls: { name: string; value: string }[] = [];

  constructor(
    tag: string,
    ownerDoc: FakeDOMDocument | null,
    useSetProperty = true,
  ) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDoc;
    const styleObj: EditorDOMStyleLike = useSetProperty
      ? {
          setProperty: (name: string, value: string): void => {
            styleObj[name] = value;
            this.setPropertyCalls.push({ name, value });
          },
        }
      : {};
    this.style = styleObj;
  }

  get children(): ArrayLike<EditorDOMElementLike> {
    return this.childList;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  appendChild(child: EditorDOMElementLike): EditorDOMElementLike {
    const fake = child as FakeDOMElement;
    if (fake.parent) {
      fake.parent.removeChild(fake);
    }
    fake.parent = this;
    this.childList.push(fake);
    return fake;
  }

  removeChild(child: EditorDOMElementLike): EditorDOMElementLike {
    const fake = child as FakeDOMElement;
    const idx = this.childList.indexOf(fake);
    if (idx !== -1) {
      this.childList.splice(idx, 1);
      fake.parent = null;
    }
    return fake;
  }

  remove(): void {
    if (this.parent) {
      this.parent.removeChild(this);
    }
  }

  findByDataRole(role: string): FakeDOMElement | null {
    if (this.getAttribute("data-four-editor") === role) {
      return this;
    }
    for (const child of this.childList) {
      const match = child.findByDataRole(role);
      if (match) return match;
    }
    return null;
  }

  findAllByDataRole(role: string): FakeDOMElement[] {
    const out: FakeDOMElement[] = [];
    if (this.getAttribute("data-four-editor") === role) {
      out.push(this);
    }
    for (const child of this.childList) {
      out.push(...child.findAllByDataRole(role));
    }
    return out;
  }
}

class FakeDOMDocument implements EditorDOMDocumentLike {
  createdCount = 0;
  readonly useSetProperty: boolean;

  constructor(useSetProperty = true) {
    this.useSetProperty = useSetProperty;
  }

  createElement(tag: string): FakeDOMElement {
    this.createdCount++;
    return new FakeDOMElement(tag, this, this.useSetProperty);
  }
}

function makeDecoration(
  id: string,
  range: Range,
  options: IModelDecoration["options"],
): IModelDecoration {
  return { id, ownerId: 0, range, options };
}

// ---------------------------------------------------------------------------
// 1. formatLineNumber
// ---------------------------------------------------------------------------

describe("formatLineNumber", () => {
  it("handles on, off, relative, interval, custom function, and wrap continuations", () => {
    expect(formatLineNumber(1, 5, "on")).toBe("1");
    expect(formatLineNumber(42, 5, "on")).toBe("42");

    expect(formatLineNumber(1, 5, "off")).toBe("");
    expect(formatLineNumber(5, 5, "off")).toBe("");

    expect(formatLineNumber(5, 5, "relative")).toBe("5");
    expect(formatLineNumber(2, 5, "relative")).toBe("3");
    expect(formatLineNumber(9, 5, "relative")).toBe("4");

    expect(formatLineNumber(10, 3, "interval")).toBe("10");
    expect(formatLineNumber(20, 3, "interval")).toBe("20");
    expect(formatLineNumber(3, 3, "interval")).toBe("3");
    expect(formatLineNumber(7, 3, "interval")).toBe("");

    const custom = (n: number): string => `L${n}`;
    expect(formatLineNumber(7, 1, custom)).toBe("L7");

    // Wrapped continuation always returns "" regardless of mode
    expect(formatLineNumber(5, 5, "on", true)).toBe("");
    expect(formatLineNumber(5, 5, "off", true)).toBe("");
    expect(formatLineNumber(5, 5, "relative", true)).toBe("");
    expect(formatLineNumber(10, 10, "interval", true)).toBe("");
    expect(formatLineNumber(5, 5, custom, true)).toBe("");
  });
});

// ---------------------------------------------------------------------------
// 2. buildEditorViewSnapshot — core, whitespace, control chars, highlights
// ---------------------------------------------------------------------------

describe("buildEditorViewSnapshot", () => {
  it("builds visible line models, handles empty selections, zero-height viewport, and disposed model", () => {
    const model = new TextModel("alpha\nbeta\ngamma");
    const options = resolveEditorOptions({
      fontSize: 14,
      lineHeight: 20,
      rulers: [80, { column: 120, color: "#ff0000" }],
      minimap: { enabled: false },
    });
    const viewport = new ViewportManager(model, options, 800, 60);

    const snapshot = buildEditorViewSnapshot({
      model,
      viewport,
      options,
      selections: [],
      overscanLines: 1,
    });

    expect(snapshot.firstViewLine).toBe(1);
    expect(snapshot.lastViewLine).toBe(3);
    expect(snapshot.lines).toHaveLength(3);
    expect(snapshot.lines[0].text).toBe("alpha");
    expect(snapshot.lines[0].isActiveLine).toBe(false);
    expect(snapshot.lines[0].highlightLine).toBe(false);
    expect(snapshot.lines[0].highlightGutter).toBe(false);
    expect(snapshot.lines[0].topPx).toBe(0);
    expect(snapshot.lines[1].topPx).toBe(20);
    expect(snapshot.lines[2].topPx).toBe(40);

    const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
    expect(snapshot.rulers).toEqual([
      { column: 80, leftPx: 80 * charWidth, color: null },
      { column: 120, leftPx: 120 * charWidth, color: "#ff0000" },
    ]);
    expect(snapshot.minimapSlider.visible).toBe(false);
    expect(snapshot.minimapStrips).toEqual([]);

    // Zero-height viewport returns empty slice
    viewport.layout(800, 0);
    const emptyViewportSnap = buildEditorViewSnapshot({
      model,
      viewport,
      options,
      selections: [new Selection(1, 1, 1, 1)],
    });
    expect(emptyViewportSnap.firstViewLine).toBe(0);
    expect(emptyViewportSnap.lastViewLine).toBe(0);
    expect(emptyViewportSnap.lines).toEqual([]);
    expect(emptyViewportSnap.overviewMarkers).toEqual([]);

    // Disposed model returns clean empty snapshot
    model.dispose();
    const disposedSnap = buildEditorViewSnapshot({
      model,
      viewport,
      options,
      selections: [new Selection(1, 1, 1, 1)],
    });
    expect(disposedSnap.lines).toEqual([]);
    expect(disposedSnap.minimapSlider.visible).toBe(false);
    expect(disposedSnap.rulers).toHaveLength(2);
    viewport.dispose();
  });

  it("honors all 5 renderWhitespace modes including tabs and surrogate pairs", () => {
    // Line 1: leading 2 spaces, 'a', single space, 'b', 2 spaces, 'c', tab, emoji, trailing 2 spaces
    // Line 2: whitespace-only " \t "
    const line1 = "  a b  c\t😀  ";
    const line2 = " \t ";
    const model = new TextModel(`${line1}\n${line2}`);
    const baseOpts = resolveEditorOptions({ tabSize: 4, lineHeight: 20 });
    const cw = baseOpts.fontInfo.typicalHalfwidthCharacterWidth;

    const runWithMode = (
      mode: "none" | "boundary" | "selection" | "trailing" | "all",
      selections: readonly Selection[] = [new Selection(1, 1, 1, 1)],
    ) => {
      const options = resolveEditorOptions({
        tabSize: 4,
        lineHeight: 20,
        renderWhitespace: mode,
        minimap: { enabled: false },
      });
      const vp = new ViewportManager(model, options, 800, 100);
      const snap = buildEditorViewSnapshot({
        model,
        viewport: vp,
        options,
        selections,
      });
      vp.dispose();
      return snap;
    };

    // 1. "none"
    const noneSnap = runWithMode("none");
    expect(noneSnap.lines[0].whitespace).toEqual([]);
    expect(noneSnap.lines[1].whitespace).toEqual([]);

    // 2. "all"
    const allSnap = runWithMode("all");
    const ws1 = allSnap.lines[0].whitespace;
    // Spaces at cols 1,2,4,6,7, tab at col 9, trailing spaces at cols 12,13 (😀 occupies cols 10-11)
    expect(ws1.map((w) => [w.column, w.kind])).toEqual([
      [1, "space"],
      [2, "space"],
      [4, "space"],
      [6, "space"],
      [7, "space"],
      [9, "tab"],
      [12, "space"],
      [13, "space"],
    ]);
    // Tab at col 9 sits at visual col 8 -> expands to 4 cols (width = 4 * cw)
    const tabMarker = ws1.find((w) => w.kind === "tab")!;
    expect(tabMarker.leftPx).toBeCloseTo(8 * cw);
    expect(tabMarker.widthPx).toBeCloseTo(4 * cw);
    // After tab (vis 12) + emoji (1 vis col = 13), first trailing space is at vis 13
    const firstTrailing = ws1.find((w) => w.column === 12)!;
    expect(firstTrailing.leftPx).toBeCloseTo(13 * cw);

    // Line 2: space(vis 0..1), tab(vis 1..4 -> width 3), space(vis 4..5)
    expect(allSnap.lines[1].whitespace.map((w) => w.widthPx / cw)).toEqual([
      1, 3, 1,
    ]);

    // 3. "trailing"
    const trailingSnap = runWithMode("trailing");
    expect(trailingSnap.lines[0].whitespace.map((w) => w.column)).toEqual([
      12, 13,
    ]);
    // Whitespace-only line marks all its whitespace as trailing
    expect(trailingSnap.lines[1].whitespace.map((w) => w.column)).toEqual([
      1, 2, 3,
    ]);

    // 4. "boundary" — skips single space between 'a' and 'b' (col 4), keeps leading, double, tab, trailing
    const boundarySnap = runWithMode("boundary");
    expect(boundarySnap.lines[0].whitespace.map((w) => w.column)).toEqual([
      1, 2, 6, 7, 9, 12, 13,
    ]);

    // 5. "selection" — empty selection yields none; non-empty selection yields only selected whitespace
    const selEmpty = runWithMode("selection", [new Selection(1, 3, 1, 3)]);
    expect(selEmpty.lines[0].whitespace).toEqual([]);

    const selMulti = runWithMode("selection", [
      new Selection(1, 4, 1, 10), // covers col 4, 6, 7, 9
      new Selection(2, 1, 2, 3), // covers col 1, 2 on line 2
    ]);
    expect(selMulti.lines[0].whitespace.map((w) => w.column)).toEqual([
      4, 6, 7, 9,
    ]);
    expect(selMulti.lines[1].whitespace.map((w) => w.column)).toEqual([1, 2]);

    // Multi-line selection spanning line 1 -> line 2
    const selSpan = runWithMode("selection", [new Selection(1, 9, 2, 2)]);
    expect(selSpan.lines[0].whitespace.map((w) => w.column)).toEqual([
      9, 12, 13,
    ]);
    expect(selSpan.lines[1].whitespace.map((w) => w.column)).toEqual([1]);

    model.dispose();
  });

  it("renders control character markers when enabled and ignores tabs/printables", () => {
    const model = new TextModel("a\x00\t\x07b\x1f\x7fc");
    const optsOff = resolveEditorOptions({
      renderControlCharacters: false,
      minimap: { enabled: false },
    });
    const vpOff = new ViewportManager(model, optsOff, 800, 100);
    const snapOff = buildEditorViewSnapshot({
      model,
      viewport: vpOff,
      options: optsOff,
      selections: [new Selection(1, 1, 1, 1)],
    });
    expect(snapOff.lines[0].controlChars).toEqual([]);
    vpOff.dispose();

    const optsOn = resolveEditorOptions({
      renderControlCharacters: true,
      tabSize: 4,
      minimap: { enabled: false },
    });
    const cw = optsOn.fontInfo.typicalHalfwidthCharacterWidth;
    const vpOn = new ViewportManager(model, optsOn, 800, 100);
    const snapOn = buildEditorViewSnapshot({
      model,
      viewport: vpOn,
      options: optsOn,
      selections: [new Selection(1, 1, 1, 1)],
    });
    expect(snapOn.lines[0].controlChars).toEqual([
      { column: 2, codePoint: 0x00, leftPx: 1 * cw },
      { column: 4, codePoint: 0x07, leftPx: 4 * cw },
      { column: 6, codePoint: 0x1f, leftPx: 6 * cw },
      { column: 7, codePoint: 0x7f, leftPx: 7 * cw },
    ]);

    vpOn.dispose();
    model.dispose();
  });

  it("supports all 4 renderLineHighlight modes", () => {
    const model = new TextModel("line1\nline2");
    const modes = [
      { mode: "none" as const, line: false, gutter: false },
      { mode: "gutter" as const, line: false, gutter: true },
      { mode: "line" as const, line: true, gutter: false },
      { mode: "all" as const, line: true, gutter: true },
    ];

    for (const entry of modes) {
      const options = resolveEditorOptions({
        renderLineHighlight: entry.mode,
        minimap: { enabled: false },
      });
      const vp = new ViewportManager(model, options, 800, 100);
      const snap = buildEditorViewSnapshot({
        model,
        viewport: vp,
        options,
        selections: [new Selection(2, 1, 2, 1)],
      });
      expect(snap.lines[0].isActiveLine).toBe(false);
      expect(snap.lines[0].highlightLine).toBe(false);
      expect(snap.lines[0].highlightGutter).toBe(false);
      expect(snap.lines[1].isActiveLine).toBe(true);
      expect(snap.lines[1].highlightLine).toBe(entry.line);
      expect(snap.lines[1].highlightGutter).toBe(entry.gutter);
      vp.dispose();
    }

    model.dispose();
  });

  it("computes indentation guides with auto and explicit activeIndentLevel", () => {
    const model = new TextModel(
      "function f() {\n    if (a) {\n        x();\n\t\ty();\n    }\n}",
    );
    const options = resolveEditorOptions({
      tabSize: 4,
      guides: { indentation: true, highlightActiveIndentation: true },
      minimap: { enabled: false },
    });
    const cw = options.fontInfo.typicalHalfwidthCharacterWidth;
    const vp = new ViewportManager(model, options, 800, 200);

    // Cursor on line 3 (8 spaces -> auto activeIndentLevel = 2)
    const snapAuto = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(3, 9, 3, 9)],
    });
    expect(snapAuto.lines[0].indentGuides).toEqual([]);
    expect(snapAuto.lines[1].indentGuides).toEqual([
      { level: 1, column: 1, leftPx: 0, isActive: false },
    ]);
    expect(snapAuto.lines[2].indentGuides).toEqual([
      { level: 1, column: 1, leftPx: 0, isActive: false },
      { level: 2, column: 5, leftPx: 4 * cw, isActive: true },
    ]);
    // Tab-indented line 4 ("\t\ty();") also has 2 guides
    expect(snapAuto.lines[3].indentGuides).toEqual([
      { level: 1, column: 1, leftPx: 0, isActive: false },
      { level: 2, column: 5, leftPx: 4 * cw, isActive: true },
    ]);

    // Explicit activeIndentLevel override
    const snapExplicit = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(1, 1, 1, 1)],
      activeIndentLevel: 1,
    });
    expect(snapExplicit.lines[2].indentGuides[0].isActive).toBe(true);
    expect(snapExplicit.lines[2].indentGuides[1].isActive).toBe(false);

    // Highlight disabled
    const optsNoHighlight = resolveEditorOptions({
      tabSize: 4,
      guides: { indentation: true, highlightActiveIndentation: false },
      minimap: { enabled: false },
    });
    vp.updateOptions(optsNoHighlight);
    const snapNoHl = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: optsNoHighlight,
      selections: [new Selection(3, 9, 3, 9)],
    });
    expect(snapNoHl.lines[2].indentGuides.every((g) => !g.isActive)).toBe(true);

    // Guides disabled
    const optsOff = resolveEditorOptions({
      guides: { indentation: false },
      minimap: { enabled: false },
    });
    vp.updateOptions(optsOff);
    const snapOff = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: optsOff,
      selections: [new Selection(3, 9, 3, 9)],
    });
    expect(snapOff.lines[2].indentGuides).toEqual([]);

    vp.dispose();
    model.dispose();
  });

  it("splits inline spans at token + decoration boundaries, handles zIndex, before/after injected text, gutter & fold states", () => {
    const model = new TextModel("const x = 42;\nreturn x;\n");
    const options = resolveEditorOptions({
      folding: true,
      showFoldingControls: "always",
      minimap: { enabled: false },
    });
    const vp = new ViewportManager(model, options, 800, 120);

    const tokensByLine = new Map<number, RenderTokenSpan[]>([
      [
        1,
        [
          {
            startColumn: 1,
            endColumn: 6,
            foreground: "#569cd6",
            fontStyle: "bold",
            className: "mtk-kw",
          },
          {
            startColumn: 7,
            endColumn: 8,
            foreground: "#9cdcfe",
            background: "#222222",
          },
          { startColumn: 11, endColumn: 13, foreground: "#b5cea8" },
        ],
      ],
    ]);

    const decorations: IModelDecoration[] = [
      // Overlapping inline decoration splitting inside "const" and across "x"
      makeDecoration("d1", new Range(1, 3, 1, 8), {
        inlineClassName: "hl-low",
        zIndex: 1,
      }),
      makeDecoration("d2", new Range(1, 6, 1, 10), {
        className: "squiggly-warning",
        inlineClassName: "hl-high",
        zIndex: 5,
      }),
      // Injected text before and after non-collapsed decoration on "x"
      makeDecoration("d3", new Range(1, 7, 1, 8), {
        before: { content: "/*var*/ ", inlineClassName: "inlay-before" },
        after: { content: ": number", inlineClassName: "inlay-after" },
      }),
      // Collapsed decoration on empty line 3 with both before & after
      makeDecoration("d4", new Range(3, 1, 3, 1), {
        before: { content: "<empty>" },
        after: { content: "!", inlineClassName: "empty-after" },
      }),
      // Gutter + whole-line + multi-line firstLineDecorationClassName + blockClassName
      makeDecoration("d5", new Range(1, 1, 2, 5), {
        isWholeLine: true,
        className: "whole-line-hl",
        blockClassName: "block-hl",
        glyphMarginClassName: "glyph-bp",
        linesDecorationsClassName: "line-dec",
        firstLineDecorationClassName: "first-line-only",
        marginClassName: "margin-hl",
      }),
    ];

    const foldMap: Record<number, FoldGutterState> = {
      1: "expanded",
      2: "collapsed",
      3: "none",
    };

    const snap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(1, 1, 1, 1)],
      decorations,
      getLineTokens: (line) => tokensByLine.get(line) ?? [],
      getFoldState: (line) => foldMap[line] ?? "none",
    });

    const line1 = snap.lines[0];
    expect(line1.gutter.foldState).toBe("expanded");
    expect(line1.gutter.glyphClasses).toEqual(["glyph-bp"]);
    expect(line1.gutter.lineDecorationClasses).toEqual([
      "line-dec",
      "first-line-only",
    ]);
    expect(line1.gutter.marginClasses).toEqual(["margin-hl"]);
    expect(line1.wholeLineClasses).toEqual(["whole-line-hl", "block-hl"]);

    // Line 2 should NOT get firstLineDecorationClassName
    const line2 = snap.lines[1];
    expect(line2.gutter.foldState).toBe("collapsed");
    expect(line2.gutter.lineDecorationClasses).toEqual(["line-dec"]);
    expect(line2.wholeLineClasses).toEqual(["whole-line-hl", "block-hl"]);

    // Verify exact span splitting on line 1:
    // [1,3) "co", [3,6) "nst", [6,7) " ", before "/*var*/ ", [7,8) "x", after ": number", [8,10) " =", [10,11) " ", [11,13) "42", [13,14) ";"
    expect(line1.spans.map((s) => [s.text, s.isInjected])).toEqual([
      ["co", false],
      ["nst", false],
      [" ", false],
      ["/*var*/ ", true],
      ["x", false],
      [": number", true],
      [" =", false],
      [" ", false],
      ["42", false],
      [";", false],
    ]);

    // Check token + zIndex-ordered decoration classes on "x"
    const xSpan = line1.spans.find((s) => s.text === "x")!;
    expect(xSpan.foreground).toBe("#9cdcfe");
    expect(xSpan.background).toBe("#222222");
    expect(xSpan.classNames).toEqual(["hl-low", "squiggly-warning", "hl-high"]);

    // Check "nst" inherits token fontStyle/foreground/className + hl-low
    const nstSpan = line1.spans.find((s) => s.text === "nst")!;
    expect(nstSpan.foreground).toBe("#569cd6");
    expect(nstSpan.fontStyle).toBe("bold");
    expect(nstSpan.classNames).toEqual(["mtk-kw", "hl-low"]);

    // Check injected spans on empty line 3 (before then after-collapsed)
    const line3 = snap.lines[2];
    expect(line3.spans).toEqual([
      {
        startColumn: 1,
        endColumn: 1,
        text: "<empty>",
        classNames: [],
        foreground: null,
        background: null,
        fontStyle: null,
        isInjected: true,
      },
      {
        startColumn: 1,
        endColumn: 1,
        text: "!",
        classNames: ["empty-after"],
        foreground: null,
        background: null,
        fontStyle: null,
        isInjected: true,
      },
    ]);

    // Folding controls hidden when showFoldingControls is "never"
    const noFoldOpts = resolveEditorOptions({
      folding: true,
      showFoldingControls: "never",
      minimap: { enabled: false },
    });
    vp.updateOptions(noFoldOpts);
    const noFoldSnap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: noFoldOpts,
      selections: [new Selection(1, 1, 1, 1)],
      getFoldState: () => "expanded",
    });
    expect(noFoldSnap.lines[0].gutter.foldState).toBe("none");

    // Empty line with no injections yields empty spans array
    const plainEmptySnap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: noFoldOpts,
      selections: [new Selection(1, 1, 1, 1)],
      decorations: [],
    });
    expect(plainEmptySnap.lines[2].spans).toEqual([]);

    vp.dispose();
    model.dispose();
  });

  it("handles word wrapping, continuation lines, and hidden folded ranges", () => {
    const model = new TextModel(
      "    abcdefghij klmnopqrst\nhidden1\nhidden2\nvisibleEnd",
    );
    const options = resolveEditorOptions({
      wordWrap: "wordWrapColumn",
      wordWrapColumn: 15,
      wrappingIndent: "same",
      lineHeight: 20,
      minimap: { enabled: false },
    });
    const cw = options.fontInfo.typicalHalfwidthCharacterWidth;
    const vp = new ViewportManager(model, options, 800, 200);
    vp.setHiddenAreas([{ startLineNumber: 2, endLineNumber: 3 }]);

    const decorations: IModelDecoration[] = [
      makeDecoration("wrap-dec", new Range(1, 1, 4, 5), {
        isWholeLine: true,
        className: "multi-whole",
        glyphMarginClassName: "multi-glyph",
      }),
      makeDecoration("hidden-only", new Range(2, 1, 2, 4), {
        inlineClassName: "never-seen",
      }),
      makeDecoration("inline-wrap", new Range(1, 10, 1, 20), {
        inlineClassName: "across-wrap",
      }),
    ];

    const snap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [
        new Selection(1, 12, 1, 20), // spans across wrap boundary
        new Selection(1, 26, 1, 26), // cursor at very end of wrapped line
      ],
      decorations,
      getFoldState: (line) => (line === 1 ? "collapsed" : "none"),
    });

    // Line 1 wraps into 2 view lines; lines 2-3 hidden; line 4 is view line 3
    expect(snap.lines).toHaveLength(3);
    expect(snap.lines[0].modelLineNumber).toBe(1);
    expect(snap.lines[0].wrapIndex).toBe(0);
    expect(snap.lines[0].gutter.lineNumberText).toBe("1");
    expect(snap.lines[0].gutter.foldState).toBe("collapsed");
    expect(snap.lines[0].gutter.glyphClasses).toEqual(["multi-glyph"]);
    expect(snap.lines[0].indentPx).toBe(0);

    expect(snap.lines[1].modelLineNumber).toBe(1);
    expect(snap.lines[1].wrapIndex).toBe(1);
    expect(snap.lines[1].gutter.lineNumberText).toBe("");
    expect(snap.lines[1].gutter.foldState).toBe("none");
    expect(snap.lines[1].gutter.glyphClasses).toEqual([]);
    expect(snap.lines[1].wholeLineClasses).toEqual(["multi-whole"]);
    expect(snap.lines[1].indentPx).toBeCloseTo(4 * cw);
    expect(snap.lines[1].indentGuides).toEqual([]);
    expect(snap.lines[1].topPx).toBe(20);

    // Selection spans both wrapped rows; cursors at col 20 & col 26 both fall on row 1
    expect(snap.lines[0].selectionRects).toHaveLength(1);
    expect(snap.lines[1].selectionRects).toHaveLength(1);
    expect(snap.lines[0].cursorRects).toHaveLength(0);
    expect(snap.lines[1].cursorRects).toHaveLength(2);
    expect(snap.lines[1].cursorRects[0].isPrimary).toBe(true);
    expect(snap.lines[1].cursorRects[1].isPrimary).toBe(false);

    // Inline decoration across wrap splits cleanly into both segments
    expect(
      snap.lines[0].spans.some((s) => s.classNames.includes("across-wrap")),
    ).toBe(true);
    expect(
      snap.lines[1].spans.some((s) => s.classNames.includes("across-wrap")),
    ).toBe(true);

    // View line 3 is model line 4
    expect(snap.lines[2].modelLineNumber).toBe(4);
    expect(snap.lines[2].text).toBe("visibleEnd");
    expect(snap.lines[2].topPx).toBe(40);

    vp.dispose();
    model.dispose();
  });

  it("computes multi-cursor selections and all 6 cursor styles", () => {
    const model = new TextModel("abcdef\nghijkl\nmnopqr");
    const styles = [
      { style: "line" as const, expectedW: 3, expectedH: 20 },
      { style: "line-thin" as const, expectedW: 1, expectedH: 20 },
      { style: "block" as const, expectedW: -1, expectedH: 20 },
      { style: "block-outline" as const, expectedW: -1, expectedH: 20 },
      { style: "underline" as const, expectedW: -1, expectedH: 2 },
      { style: "underline-thin" as const, expectedW: -1, expectedH: 1 },
    ];

    for (const entry of styles) {
      const options = resolveEditorOptions({
        lineHeight: 20,
        cursorStyle: entry.style,
        cursorWidth: 3,
        minimap: { enabled: false },
      });
      const cw = options.fontInfo.typicalHalfwidthCharacterWidth;
      const vp = new ViewportManager(model, options, 800, 100);

      const snap = buildEditorViewSnapshot({
        model,
        viewport: vp,
        options,
        selections: [
          new Selection(1, 2, 2, 4), // primary multi-line LTR selection
          new Selection(3, 5, 3, 2), // secondary RTL selection on line 3
        ],
      });

      // Line 1: selection from col 2 to end + 1 char width for newline
      expect(snap.lines[0].selectionRects).toHaveLength(1);
      expect(snap.lines[0].selectionRects[0].isPrimary).toBe(true);
      expect(snap.lines[0].selectionRects[0].leftPx).toBeCloseTo(1 * cw);
      expect(snap.lines[0].selectionRects[0].widthPx).toBeCloseTo(6 * cw);

      // Line 2: selection from col 1 to col 4 + primary cursor at col 4
      expect(snap.lines[1].selectionRects[0].leftPx).toBeCloseTo(0);
      expect(snap.lines[1].selectionRects[0].widthPx).toBeCloseTo(3 * cw);
      expect(snap.lines[1].cursorRects).toHaveLength(1);
      const primaryCursor = snap.lines[1].cursorRects[0];
      expect(primaryCursor.isPrimary).toBe(true);
      expect(primaryCursor.style).toBe(entry.style);
      expect(primaryCursor.leftPx).toBeCloseTo(3 * cw);
      expect(primaryCursor.widthPx).toBeCloseTo(
        entry.expectedW === -1 ? cw : entry.expectedW,
      );
      expect(primaryCursor.heightPx).toBe(entry.expectedH);

      // Line 3: secondary RTL selection [2..5) with cursor at positionColumn = 2
      expect(snap.lines[2].selectionRects[0].isPrimary).toBe(false);
      expect(snap.lines[2].selectionRects[0].leftPx).toBeCloseTo(1 * cw);
      expect(snap.lines[2].selectionRects[0].widthPx).toBeCloseTo(3 * cw);
      expect(snap.lines[2].cursorRects[0].isPrimary).toBe(false);
      expect(snap.lines[2].cursorRects[0].leftPx).toBeCloseTo(1 * cw);

      vp.dispose();
    }

    model.dispose();
  });

  it("populates sticky scroll lines, minimap strips/slider, and overview ruler markers", () => {
    const lines: string[] = [];
    lines.push("class Outer {");
    lines.push("  method() {");
    for (let i = 3; i <= 30; i++) {
      lines.push(`    const v${i} = ${i};`);
    }
    lines.push("  }");
    lines.push("}");

    const model = new TextModel(lines.join("\n"));
    model.deltaDecorations(
      [],
      [
        {
          range: new Range(5, 1, 5, 10),
          options: {
            overviewRuler: {
              color: "#cc0000",
              darkColor: "#ff5555",
              position: OverviewRulerLane.Right,
            },
            minimap: { color: "#ffaa00", position: 1 },
          },
        },
      ],
    );

    const options = resolveEditorOptions({
      lineHeight: 20,
      stickyScroll: { enabled: true, maxLineCount: 3 },
      minimap: { enabled: true, size: "proportional" },
      overviewRulerLanes: 3,
    });
    const vp = new ViewportManager(model, options, 800, 100);
    vp.setStickyScopes([
      { startLineNumber: 1, endLineNumber: 32 },
      { startLineNumber: 2, endLineNumber: 31 },
    ]);
    vp.setScrollTop(100); // top visible line is 6

    const sharedMinimap = new MinimapModel();
    const snapLight = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(6, 1, 6, 1)],
      minimapModel: sharedMinimap,
      getLineTokens: () => [
        { startColumn: 1, endColumn: 6, foreground: "#569cd6" },
        { startColumn: 7, endColumn: 10 }, // no foreground
      ],
      darkTheme: false,
    });

    expect(snapLight.stickyLines).toEqual([
      {
        modelLineNumber: 1,
        text: "class Outer {",
        topPx: 0,
        lineNumberText: "1",
      },
      {
        modelLineNumber: 2,
        text: "  method() {",
        topPx: 20,
        lineNumberText: "2",
      },
    ]);
    expect(snapLight.minimapSlider.visible).toBe(true);
    expect(snapLight.minimapStrips.length).toBeGreaterThan(0);
    expect(snapLight.minimapStrips[0].runs[0].color).toBe("#569cd6");
    expect(snapLight.overviewMarkers).toHaveLength(1);
    expect(snapLight.overviewMarkers[0].color).toBe("#cc0000");

    // Dark theme selects darkColor for overview ruler
    const snapDark = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(6, 1, 6, 1)],
      darkTheme: true,
    });
    expect(snapDark.overviewMarkers[0].color).toBe("#ff5555");

    // Overview ruler disabled when overviewRulerLanes is 0
    const noOverviewOpts = resolveEditorOptions({
      lineHeight: 20,
      minimap: { enabled: false },
      overviewRulerLanes: 0,
    });
    vp.updateOptions(noOverviewOpts);
    const snapNoOverview = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: noOverviewOpts,
      selections: [new Selection(6, 1, 6, 1)],
    });
    expect(snapNoOverview.overviewMarkers).toEqual([]);

    vp.dispose();
    model.dispose();
  });

  it("scales in O(visible lines) on a 100,000-line document", () => {
    const bigLines: string[] = [];
    for (let i = 1; i <= 100_000; i++) {
      bigLines.push(`const line_${i} = ${i};`);
    }
    const model = new TextModel(bigLines.join("\n"));
    const options = resolveEditorOptions({
      lineHeight: 20,
      minimap: { enabled: true, size: "fit" },
    });
    const vp = new ViewportManager(model, options, 800, 400);
    vp.setScrollTop(50_000 * 20);

    const snap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(50_005, 1, 50_005, 1)],
      decorations: [
        makeDecoration("far-before", new Range(10, 1, 10, 5), {
          inlineClassName: "offscreen-top",
        }),
        makeDecoration("far-after", new Range(99_000, 1, 99_000, 5), {
          inlineClassName: "offscreen-bottom",
        }),
      ],
      overscanLines: 2,
    });

    expect(snap.firstViewLine).toBe(49_999);
    expect(snap.lastViewLine).toBe(50_022);
    expect(snap.lines.length).toBe(24);
    expect(snap.lines[0].modelLineNumber).toBe(49_999);
    expect(snap.lines[0].text).toBe("const line_49999 = 49999;");
    expect(snap.minimapStrips.length).toBeLessThanOrEqual(200);

    vp.dispose();
    model.dispose();
  });
});

// ---------------------------------------------------------------------------
// 3. EditorDOMRenderer — mounting, styles, theme vars, pooling, dispose
// ---------------------------------------------------------------------------

describe("EditorDOMRenderer", () => {
  it("throws when neither options.document nor container.ownerDocument is available", () => {
    const bareContainer = new FakeDOMElement("div", null);
    expect(() => new EditorDOMRenderer(bareContainer)).toThrow(
      /requires a document/i,
    );
  });

  it("mounts root, optional styles, accessible textarea, and applies theme variables with and without setProperty", () => {
    // Default mount using container.ownerDocument + injectStyles: true
    const doc = new FakeDOMDocument(true);
    const container = new FakeDOMElement("div", doc);
    const renderer = new EditorDOMRenderer(container);

    expect(container.childList).toHaveLength(2);
    const styleEl = container.childList[0];
    expect(styleEl.tagName).toBe("STYLE");
    expect(styleEl.getAttribute("data-four-editor")).toBe("styles");
    expect(styleEl.textContent).toBe(EDITOR_BASE_CSS);
    expect(EDITOR_BASE_CSS).toContain('[data-four-editor="root"]');
    expect(EDITOR_BASE_CSS).toContain("--four-editor-bg");

    const rootEl = renderer.getRootElement() as FakeDOMElement;
    expect(rootEl.getAttribute("data-four-editor")).toBe("root");
    const inputEl = renderer.getInputElement() as FakeDOMElement;
    expect(inputEl.tagName).toBe("TEXTAREA");
    expect(inputEl.getAttribute("data-four-editor")).toBe("input");
    expect(inputEl.getAttribute("aria-label")).toBe("Editor content");
    expect(inputEl.getAttribute("aria-multiline")).toBe("true");

    renderer.applyThemeVariables({
      "--four-editor-bg": "#111111",
      "four-editor-fg": "#eeeeee",
    });
    expect(rootEl.setPropertyCalls).toEqual([
      { name: "--four-editor-bg", value: "#111111" },
      { name: "--four-editor-fg", value: "#eeeeee" },
    ]);

    // Dispose detaches both root and injected style, and is idempotent
    renderer.dispose();
    expect(container.childList).toHaveLength(0);
    expect(renderer.getPooledLineCount()).toBe(0);
    renderer.dispose();
    renderer.applyThemeVariables({ "--four-editor-bg": "#ffffff" });
    expect(rootEl.setPropertyCalls).toHaveLength(2);

    // Mount with explicit options.document, injectStyles: false, custom ariaLabel, and no setProperty
    const docNoSetProp = new FakeDOMDocument(false);
    const container2: EditorDOMHost = new FakeDOMElement("div", null, false);
    const renderer2 = new EditorDOMRenderer(container2, {
      document: docNoSetProp,
      injectStyles: false,
      ariaLabel: "SQL query editor",
    });

    expect((container2 as FakeDOMElement).childList).toHaveLength(1);
    expect(renderer2.getInputElement().getAttribute("aria-label")).toBe(
      "SQL query editor",
    );
    renderer2.applyThemeVariables({ "--four-editor-cursor": "#00ff00" });
    expect(renderer2.getRootElement().style["--four-editor-cursor"]).toBe(
      "#00ff00",
    );

    renderer2.dispose();
    expect((container2 as FakeDOMElement).childList).toHaveLength(0);
  });

  it("renders full view snapshots including overlays, rulers, sticky headers, minimap, and overview ruler", () => {
    const doc = new FakeDOMDocument(true);
    const container = new FakeDOMElement("div", doc);
    const renderer = new EditorDOMRenderer(container);

    const model = new TextModel(
      "class App {\n    const a = '\x07';\t \n    return a;\n}",
    );
    const options = resolveEditorOptions({
      lineHeight: 20,
      tabSize: 4,
      renderWhitespace: "all",
      renderControlCharacters: true,
      renderLineHighlight: "all",
      rulers: [40, { column: 80, color: "#ff00ff" }],
      stickyScroll: { enabled: true, maxLineCount: 2 },
      minimap: { enabled: true, size: "proportional" },
      overviewRulerLanes: 3,
      folding: true,
      showFoldingControls: "always",
      wordWrap: "wordWrapColumn",
      wordWrapColumn: 12,
      wrappingIndent: "same",
    });
    const vp = new ViewportManager(model, options, 800, 120);
    vp.setStickyScopes([{ startLineNumber: 1, endLineNumber: 4 }]);
    vp.setScrollTop(20);

    const decorations: IModelDecoration[] = [
      makeDecoration("dec-1", new Range(2, 1, 2, 10), {
        isWholeLine: true,
        className: "hl-whole",
        glyphMarginClassName: "bp",
        linesDecorationsClassName: "fold-extra",
        marginClassName: "margin-extra",
        before: { content: "hint:", inlineClassName: "hint-cls" },
        minimap: { color: "#00ccff" },
        overviewRuler: { color: "#ff3300", position: OverviewRulerLane.Left },
      }),
    ];

    const snap = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options,
      selections: [new Selection(2, 5, 2, 12), new Selection(3, 5, 3, 10)],
      decorations,
      getLineTokens: () => [
        {
          startColumn: 5,
          endColumn: 10,
          foreground: "#569cd6",
          background: "#101010",
          fontStyle: "italic",
          className: "tok-kw",
        },
      ],
      getFoldState: (line) =>
        line === 2 ? "expanded" : line === 3 ? "collapsed" : "none",
    });

    renderer.render(snap);
    const root = renderer.getRootElement() as FakeDOMElement;

    expect(root.style.width).toBe("800px");
    expect(root.style.height).toBe("120px");

    const linesLayer = root.findByDataRole("lines")!;
    expect(linesLayer.childList.length).toBe(snap.lines.length);
    expect(linesLayer.childList[0].className).toContain(
      "four-editor-line-active",
    );
    expect(linesLayer.childList[0].className).toContain("hl-whole");

    // Check wrapped continuation paddingLeft
    const wrappedRow = linesLayer.childList.find(
      (el) => el.style.paddingLeft && el.style.paddingLeft.length > 0,
    );
    expect(wrappedRow).toBeDefined();

    // Check gutter fold chevrons & active highlight
    const gutterLayer = root.findByDataRole("gutter")!;
    expect(gutterLayer.childList[0].className).toContain(
      "four-editor-gutter-active",
    );
    expect(gutterLayer.childList[0].className).toContain("margin-extra");
    const folds = gutterLayer.findAllByDataRole("fold");
    expect(folds.some((f) => f.textContent === "▾")).toBe(true);
    expect(folds.some((f) => f.textContent === "▸")).toBe(true);

    // Check injected span, guides, whitespace, control chars, selections, cursors
    const spans = linesLayer.findAllByDataRole("span");
    expect(spans.some((s) => s.getAttribute("data-injected") === "true")).toBe(
      true,
    );
    expect(spans.some((s) => s.style.fontStyle === "italic")).toBe(true);
    expect(linesLayer.findAllByDataRole("indent-guide").length).toBeGreaterThan(
      0,
    );
    const wsEls = linesLayer.findAllByDataRole("whitespace");
    expect(wsEls.some((w) => w.textContent === "·")).toBe(true);
    expect(wsEls.some((w) => w.textContent === "→")).toBe(true);
    const ctrlEls = linesLayer.findAllByDataRole("control-char");
    expect(ctrlEls.some((c) => c.textContent === "\\x07")).toBe(true);
    const selEls = linesLayer.findAllByDataRole("selection");
    expect(selEls.some((s) => s.className === "four-editor-selection")).toBe(
      true,
    );
    expect(
      selEls.some((s) =>
        s.className.includes("four-editor-selection-secondary"),
      ),
    ).toBe(true);
    const curEls = linesLayer.findAllByDataRole("cursor");
    expect(curEls.some((c) => c.className === "four-editor-cursor")).toBe(true);
    expect(
      curEls.some((c) => c.className.includes("four-editor-cursor-secondary")),
    ).toBe(true);

    // Check rulers, sticky scroll, minimap, overview ruler
    const rulers = root.findAllByDataRole("ruler");
    expect(rulers).toHaveLength(2);
    expect(rulers[1].style.backgroundColor).toBe("#ff00ff");

    const stickyLayer = root.findByDataRole("sticky")!;
    expect(stickyLayer.style.display).toBe("");
    expect(stickyLayer.findAllByDataRole("sticky-line")).toHaveLength(1);
    expect(stickyLayer.findAllByDataRole("sticky-line")[0].textContent).toBe(
      "class App {",
    );

    const minimapLayer = root.findByDataRole("minimap")!;
    expect(minimapLayer.style.display).toBe("");
    expect(
      minimapLayer.findAllByDataRole("minimap-strip").length,
    ).toBeGreaterThan(0);

    const overviewLayer = root.findByDataRole("overview")!;
    expect(overviewLayer.style.display).toBe("");
    expect(overviewLayer.findAllByDataRole("overview-marker")).toHaveLength(1);
    expect(
      overviewLayer.findAllByDataRole("overview-marker")[0].style
        .backgroundColor,
    ).toBe("#ff3300");

    // Re-render with empty sticky / hidden minimap / hidden overview to exercise hide branches
    vp.setScrollTop(0);
    const hiddenOpts = resolveEditorOptions({
      lineHeight: 20,
      stickyScroll: { enabled: false },
      minimap: { enabled: false },
      overviewRulerLanes: 0,
    });
    vp.updateOptions(hiddenOpts);
    const snapHidden = buildEditorViewSnapshot({
      model,
      viewport: vp,
      options: hiddenOpts,
      selections: [new Selection(1, 1, 1, 1)],
      decorations: [],
    });
    renderer.render(snapHidden);

    expect(stickyLayer.style.display).toBe("none");
    expect(minimapLayer.style.display).toBe("none");
    expect(overviewLayer.style.display).toBe("none");

    renderer.dispose();
    // Rendering after dispose is a safe no-op
    renderer.render(snap);
    vp.dispose();
    model.dispose();
  });

  it("reuses pooled line DOM nodes across 100k-line scrolls and shrinks cleanly without leaks", () => {
    const doc = new FakeDOMDocument(true);
    const container = new FakeDOMElement("div", doc);
    const renderer = new EditorDOMRenderer(container);

    const rawLines: string[] = [];
    for (let i = 1; i <= 100_000; i++) {
      rawLines.push(`row_${i}`);
    }
    const model = new TextModel(rawLines.join("\n"));
    const options = resolveEditorOptions({
      lineHeight: 20,
      minimap: { enabled: false },
    });
    const vp = new ViewportManager(model, options, 800, 400); // 20 visible lines

    const renderAtScroll = (scrollTop: number) => {
      vp.setScrollTop(scrollTop);
      const snap = buildEditorViewSnapshot({
        model,
        viewport: vp,
        options,
        selections: [new Selection(1, 1, 1, 1)],
      });
      renderer.render(snap);
      return snap;
    };

    const snap0 = renderAtScroll(0);
    const root = renderer.getRootElement() as FakeDOMElement;
    const linesLayer = root.findByDataRole("lines")!;
    const gutterLayer = root.findByDataRole("gutter")!;

    expect(snap0.lines).toHaveLength(20);
    expect(renderer.getPooledLineCount()).toBe(20);
    const firstRowRef = linesLayer.childList[0];
    const createdAfterInitial = doc.createdCount;

    // Scroll repeatedly across the 100k-line document with steady visible count
    renderAtScroll(25_000 * 20);
    renderAtScroll(50_000 * 20);
    renderAtScroll(80_000 * 20);

    // Zero new DOM nodes allocated during steady scrolling; exact same row element updated in place!
    expect(doc.createdCount).toBe(createdAfterInitial);
    expect(renderer.getPooledLineCount()).toBe(20);
    expect(linesLayer.childList[0]).toBe(firstRowRef);
    expect(firstRowRef.getAttribute("data-model-line")).toBe("80001");
    expect(firstRowRef.findAllByDataRole("span")[0].textContent).toBe(
      "row_80001",
    );

    // Slight drop (20 -> 18) keeps slack rows hidden without tearing down DOM
    vp.layout(800, 360);
    renderAtScroll(80_000 * 20);
    expect(renderer.getPooledLineCount()).toBe(20);
    expect(linesLayer.childList[18].style.display).toBe("none");
    expect(gutterLayer.childList[18].style.display).toBe("none");

    // Large viewport shrink (20 -> 4) shrinks pool and detaches excess DOM nodes
    vp.layout(800, 80);
    renderAtScroll(80_000 * 20);
    expect(renderer.getPooledLineCount()).toBeLessThanOrEqual(8);
    expect(linesLayer.childList.length).toBe(renderer.getPooledLineCount());
    expect(gutterLayer.childList.length).toBe(renderer.getPooledLineCount());

    // Zero-height viewport shrinks pool cleanly to 0
    vp.layout(800, 0);
    renderAtScroll(0);
    expect(renderer.getPooledLineCount()).toBe(0);
    expect(linesLayer.childList).toHaveLength(0);
    expect(gutterLayer.childList).toHaveLength(0);

    renderer.dispose();
    vp.dispose();
    model.dispose();
  });
});
