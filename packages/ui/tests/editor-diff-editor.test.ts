import { afterEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "../src/editor/code-editor.js";
import {
  DiffEditor,
  createDiffEditor,
  type DiffInlineDeletedZoneData,
  type DiffSpacerZoneData,
  type IDiffUpdateEvent,
} from "../src/editor/diff-editor.js";
import { TextModel } from "../src/editor/text-model.js";
import { ThemeService } from "../src/editor/themes.js";
import { OverviewRulerLane, Position, Range } from "../src/editor/types.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
  EditorDOMHost,
  EditorDOMStyleLike,
} from "../src/editor/view-renderer.js";
import { UIWidget } from "../src/widget.js";

// ---------------------------------------------------------------------------
// Minimal deterministic duck-typed DOM host fake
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
  clientWidth?: number;
  clientHeight?: number;
  scrollTop?: number;
  scrollLeft?: number;

  constructor(tag: string, ownerDoc: FakeDOMDocument | null) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDoc;
    const styleObj: EditorDOMStyleLike = {
      setProperty: (name: string, value: string): void => {
        styleObj[name] = value;
      },
    };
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

  queryByAttr(attr: string, value: string): FakeDOMElement | null {
    if (this.attributes.get(attr) === value) return this;
    for (const child of this.childList) {
      const found = child.queryByAttr(attr, value);
      if (found) return found;
    }
    return null;
  }
}

class FakeDOMDocument implements EditorDOMDocumentLike {
  createElement(tag: string): FakeDOMElement {
    return new FakeDOMElement(tag, this);
  }
}

function createFakeHost(
  width = 900,
  height = 500,
): { readonly doc: FakeDOMDocument; readonly container: FakeDOMElement } {
  const doc = new FakeDOMDocument();
  const container = doc.createElement("div");
  container.clientWidth = width;
  container.clientHeight = height;
  return { doc, container };
}

// ---------------------------------------------------------------------------
// Test lifecycle cleanup
// ---------------------------------------------------------------------------

const disposables: { dispose(): void }[] = [];

function track<T extends { dispose(): void }>(item: T): T {
  disposables.push(item);
  return item;
}

afterEach(() => {
  while (disposables.length > 0) {
    disposables.pop()!.dispose();
  }
});

// ---------------------------------------------------------------------------
// Suites
// ---------------------------------------------------------------------------

describe("DiffEditor — construction, options, and DOM mounting", () => {
  it("creates a headless DiffEditor via createDiffEditor with deterministic IDs and child editors", () => {
    const d1 = track(createDiffEditor(null));
    const d2 = track(createDiffEditor(null));

    expect(d1).toBeInstanceOf(DiffEditor);
    expect(d1).toBeInstanceOf(UIWidget);
    expect(d1.getId()).toMatch(/^diff-editor-\d+$/);
    expect(d2.getId()).not.toBe(d1.getId());

    const orig = d1.getOriginalEditor();
    const mod = d1.getModifiedEditor();
    expect(orig).toBeInstanceOf(CodeEditor);
    expect(mod).toBeInstanceOf(CodeEditor);
    expect(d1.children).toContain(orig);
    expect(d1.children).toContain(mod);

    expect(orig.getOption("readOnly")).toBe(true);
    expect(mod.getOption("readOnly")).toBe(false);
    expect(d1.getModel()).toBeNull();
    expect(d1.getLineChanges()).toBeNull();
    expect(d1.getUnchangedRegions()).toEqual([]);
    expect(d1.recomputeDiff()).toBeNull();
    expect(d1.isDisposed()).toBe(false);

    const opts = d1.getDiffOptions();
    expect(opts).toEqual({
      renderSideBySide: true,
      originalEditable: false,
      ignoreTrimWhitespace: true,
      renderIndicators: true,
      enableSplitViewResizing: true,
      splitViewDefaultRatio: 0.5,
      maxComputationEditDistance: 4096,
      hideUnchangedRegions: {
        enabled: false,
        revealLineCount: 20,
        minimumLineCount: 4,
        contextLineCount: 3,
      },
      syncScroll: true,
    });
  });

  it("clamps and normalizes diff options and forwards theme and services", () => {
    const themes = new ThemeService();
    const diff = track(
      createDiffEditor(
        null,
        {
          renderSideBySide: false,
          originalEditable: true,
          ignoreTrimWhitespace: false,
          renderIndicators: false,
          enableSplitViewResizing: false,
          splitViewDefaultRatio: 0.99,
          maxComputationEditDistance: 128.9,
          hideUnchangedRegions: {
            enabled: true,
            revealLineCount: 0,
            minimumLineCount: -5,
            contextLineCount: -2,
          },
          syncScroll: false,
          readOnly: true,
          theme: "vs",
          ariaLabel: "Custom Diff",
        },
        { themes },
      ),
    );

    expect(themes.getThemeName()).toBe("vs");
    expect(diff.accessibility?.label).toBe("Custom Diff");
    expect(diff.getOriginalEditor().getOption("readOnly")).toBe(false);
    expect(diff.getModifiedEditor().getOption("readOnly")).toBe(true);
    expect(diff.getOriginalEditor().visible).toBe(false);
    expect(diff.getOriginalEditor().enabled).toBe(false);

    const opts = diff.getDiffOptions();
    expect(opts.renderSideBySide).toBe(false);
    expect(opts.originalEditable).toBe(true);
    expect(opts.ignoreTrimWhitespace).toBe(false);
    expect(opts.renderIndicators).toBe(false);
    expect(opts.enableSplitViewResizing).toBe(false);
    expect(opts.splitViewDefaultRatio).toBe(0.85);
    expect(opts.maxComputationEditDistance).toBe(128);
    expect(opts.hideUnchangedRegions).toEqual({
      enabled: true,
      revealLineCount: 1,
      minimumLineCount: 1,
      contextLineCount: 0,
    });
    expect(opts.syncScroll).toBe(false);

    // Lower clamp & non-finite fallbacks
    diff.updateOptions({
      splitViewDefaultRatio: 0.01,
      maxComputationEditDistance: Number.NaN,
    });
    expect(diff.getDiffOptions().splitViewDefaultRatio).toBe(0.15);
    expect(diff.getDiffOptions().maxComputationEditDistance).toBe(4096);

    diff.updateOptions({
      splitViewDefaultRatio: Number.POSITIVE_INFINITY,
    });
    expect(diff.getDiffOptions().splitViewDefaultRatio).toBe(0.5);
  });

  it("mounts split DOM containers under [data-four-diff-editor='root'] when container has ownerDocument", () => {
    const { container } = createFakeHost(1000, 600);
    const diff = track(
      createDiffEditor(container, { splitViewDefaultRatio: 0.4 }),
    );

    const root = container.queryByAttr("data-four-diff-editor", "root");
    const origEl = container.queryByAttr("data-four-diff-editor", "original");
    const modEl = container.queryByAttr("data-four-diff-editor", "modified");

    expect(root).not.toBeNull();
    expect(origEl).not.toBeNull();
    expect(modEl).not.toBeNull();
    expect(diff.getOriginalEditor().domRenderer).not.toBeNull();
    expect(diff.getModifiedEditor().domRenderer).not.toBeNull();

    // Layout uses container's clientWidth/clientHeight intrinsically
    diff.layout();
    expect(root!.style.width).toBe("1000px");
    expect(root!.style.height).toBe("600px");
    expect(origEl!.style.display).toBe("");
    expect(origEl!.style.left).toBe("0px");
    expect(origEl!.style.width).toBe("400px");
    expect(modEl!.style.left).toBe("400px");
    expect(modEl!.style.width).toBe("600px");

    // Switching to inline updates DOM containers
    diff.updateOptions({ renderSideBySide: false });
    expect(origEl!.style.display).toBe("none");
    expect(origEl!.style.width).toBe("0px");
    expect(modEl!.style.left).toBe("0px");
    expect(modEl!.style.width).toBe("1000px");

    // Disposing removes root from container
    diff.dispose();
    expect(container.queryByAttr("data-four-diff-editor", "root")).toBeNull();
  });

  it("handles initial inline mode on DOM host and toggling before first layout", () => {
    const { container } = createFakeHost(800, 400);
    const diff = track(
      createDiffEditor(container, { renderSideBySide: false }),
    );

    const origEl = container.queryByAttr("data-four-diff-editor", "original")!;
    expect(origEl.style.display).toBe("none");

    // Toggle before layout() has run
    diff.updateOptions({ renderSideBySide: true });
    expect(origEl.style.display).toBe("");

    diff.updateOptions({ renderSideBySide: false });
    expect(origEl.style.display).toBe("none");
  });

  it("falls back to headless child editors if container lacks ownerDocument", () => {
    const bareContainer = new FakeDOMElement("div", null);
    bareContainer.clientWidth = 640;
    bareContainer.clientHeight = 320;
    const diff = track(createDiffEditor(bareContainer as EditorDOMHost));
    expect(diff.getOriginalEditor().domRenderer).toBeNull();
    expect(diff.getModifiedEditor().domRenderer).toBeNull();
    diff.layout();
    expect(diff.measuredWidth).toBe(640);
    expect(diff.measuredHeight).toBe(320);
  });
});

describe("DiffEditor — UIWidget layout in side-by-side and inline modes", () => {
  it("splits width according to splitViewDefaultRatio and supports live toggling", () => {
    const diff = track(createDiffEditor(null, { splitViewDefaultRatio: 0.35 }));
    const origModel = track(new TextModel("a\nb\nc"));
    const modModel = track(new TextModel("a\nB\nc"));
    diff.setModel({ original: origModel, modified: modModel });

    diff.layout({ width: 1000, height: 400 });

    const orig = diff.getOriginalEditor();
    const mod = diff.getModifiedEditor();
    expect(orig.visible).toBe(true);
    expect(orig.enabled).toBe(true);
    expect(orig.measuredWidth).toBe(350);
    expect(orig.measuredHeight).toBe(400);
    expect(orig.layoutLeft).toBe(0);
    expect(orig.getLayoutInfo().width).toBe(350);

    expect(mod.measuredWidth).toBe(650);
    expect(mod.measuredHeight).toBe(400);
    expect(mod.layoutLeft).toBe(350);
    expect(mod.getLayoutInfo().width).toBe(650);

    // Update split ratio live
    diff.updateOptions({ splitViewDefaultRatio: 0.6 });
    expect(orig.measuredWidth).toBe(600);
    expect(mod.measuredWidth).toBe(400);
    expect(mod.layoutLeft).toBe(600);

    // Toggle to inline mode live
    diff.updateOptions({ renderSideBySide: false });
    expect(orig.visible).toBe(false);
    expect(orig.enabled).toBe(false);
    expect(mod.measuredWidth).toBe(1000);
    expect(mod.measuredHeight).toBe(400);
    expect(mod.layoutLeft).toBe(0);
    expect(mod.getLayoutInfo().width).toBe(1000);

    // Toggle back to side-by-side mode
    diff.updateOptions({ renderSideBySide: true });
    expect(orig.visible).toBe(true);
    expect(orig.enabled).toBe(true);
    expect(orig.measuredWidth).toBe(600);
    expect(mod.measuredWidth).toBe(400);
    expect(mod.layoutLeft).toBe(600);
  });

  it("respects default intrinsic dimensions and widget padding", () => {
    const diff = track(createDiffEditor(null));
    diff.padding.set(10, 20, 10, 20);
    diff.layout();

    expect(diff.measuredWidth).toBe(800);
    expect(diff.measuredHeight).toBe(400);
    // contentWidth = 800 - 40 = 760, contentHeight = 400 - 20 = 380
    expect(diff.getOriginalEditor().measuredWidth).toBe(380);
    expect(diff.getOriginalEditor().measuredHeight).toBe(380);
    expect(diff.getOriginalEditor().layoutLeft).toBe(20);
    expect(diff.getOriginalEditor().layoutTop).toBe(10);
    expect(diff.getModifiedEditor().layoutLeft).toBe(400);
    expect(diff.getModifiedEditor().layoutTop).toBe(10);
  });
});

describe("DiffEditor — live diff computation, decorations, and view zones", () => {
  it("computes line and char diffs, projects decorations, and re-diffs on model edits", () => {
    const diff = track(createDiffEditor(null, { originalEditable: true }));
    const orig = track(new TextModel("alpha\nhello world\nomega"));
    const mod = track(new TextModel("alpha\nhello fourJS\nomega"));

    const events: IDiffUpdateEvent[] = [];
    const sub = diff.onDidUpdateDiff((e) => events.push(e));

    diff.setModel({ original: orig, modified: mod });
    // Setting identical model pair again is a no-op
    diff.setModel({ original: orig, modified: mod });

    expect(events).toHaveLength(1);
    expect(events[0].identical).toBe(false);
    expect(events[0].quitEarly).toBe(false);
    expect(diff.getLineChanges()).toHaveLength(1);

    // Original decorations: whole-line removed + char removed ("world")
    const origDecs = orig.getAllDecorations();
    const origLineDec = origDecs.find(
      (d) => d.options.className === "four-editor-diff-removed-line",
    );
    const origCharDec = origDecs.find(
      (d) => d.options.className === "four-editor-diff-removed-char",
    );
    expect(origLineDec).toBeDefined();
    expect(origLineDec!.options.isWholeLine).toBe(true);
    expect(origLineDec!.options.linesDecorationsClassName).toBe(
      "four-editor-diff-removed-indicator",
    );
    expect(origLineDec!.options.overviewRuler?.position).toBe(
      OverviewRulerLane.Full,
    );
    expect(origCharDec).toBeDefined();
    expect(origCharDec!.range.startLineNumber).toBe(2);

    // Modified decorations: whole-line inserted + char inserted ("fourJS")
    const modDecs = mod.getAllDecorations();
    const modLineDec = modDecs.find(
      (d) => d.options.className === "four-editor-diff-inserted-line",
    );
    const modCharDec = modDecs.find(
      (d) => d.options.className === "four-editor-diff-inserted-char",
    );
    expect(modLineDec).toBeDefined();
    expect(modLineDec!.options.isWholeLine).toBe(true);
    expect(modLineDec!.options.linesDecorationsClassName).toBe(
      "four-editor-diff-inserted-indicator",
    );
    expect(modLineDec!.options.overviewRuler?.position).toBe(
      OverviewRulerLane.Full,
    );
    expect(modCharDec).toBeDefined();
    expect(modCharDec!.range.startLineNumber).toBe(2);

    // Editing modified model to match original triggers automatic re-diff -> identical
    diff
      .getModifiedEditor()
      .executeEdits("test", [{ range: new Range(2, 7, 2, 13), text: "world" }]);
    expect(events).toHaveLength(2);
    expect(events[1].identical).toBe(true);
    expect(diff.getLineChanges()).toEqual([]);
    expect(orig.getAllDecorations()).toEqual([]);
    expect(mod.getAllDecorations()).toEqual([]);

    // Editing original model when originalEditable: true triggers automatic re-diff
    diff
      .getOriginalEditor()
      .executeEdits("test", [{ range: new Range(1, 1, 1, 6), text: "ALPHA" }]);
    expect(events).toHaveLength(3);
    expect(events[2].identical).toBe(false);
    expect(diff.getLineChanges()).toHaveLength(1);

    // Toggling renderIndicators omits gutter indicator class
    diff.updateOptions({ renderIndicators: false });
    expect(events).toHaveLength(4);
    const origLineNoInd = orig
      .getAllDecorations()
      .find((d) => d.options.className === "four-editor-diff-removed-line");
    expect(origLineNoInd?.options.linesDecorationsClassName).toBeUndefined();

    sub.dispose();
  });

  it("handles pure char insertion/deletion, ignoreTrimWhitespace, and maxComputationEditDistance", () => {
    const diff = track(createDiffEditor(null, { ignoreTrimWhitespace: true }));
    const orig = track(new TextModel("  foo\nbar baz"));
    const mod = track(new TextModel("foo\nbar"));

    diff.setModel({ original: orig, modified: mod });
    // Line 1 ignored due to ignoreTrimWhitespace: true; line 2 is pure char deletion (" baz")
    expect(diff.getLineChanges()).toHaveLength(1);
    expect(
      orig
        .getAllDecorations()
        .some((d) => d.options.className === "four-editor-diff-removed-char"),
    ).toBe(true);
    expect(
      mod
        .getAllDecorations()
        .some((d) => d.options.className === "four-editor-diff-inserted-char"),
    ).toBe(false);

    // Disable ignoreTrimWhitespace -> line 1 now differs too
    diff.updateOptions({ ignoreTrimWhitespace: false });
    expect(diff.getLineChanges()![0].originalStartLineNumber).toBe(1);

    // Pure char insertion on line 2
    mod.setValue("  foo\nbar baz extra");
    expect(
      mod
        .getAllDecorations()
        .some((d) => d.options.className === "four-editor-diff-inserted-char"),
    ).toBe(true);

    // Deterministic early exit when edit distance cap is 0
    const evts: IDiffUpdateEvent[] = [];
    diff.onDidUpdateDiff((e) => evts.push(e));
    diff.updateOptions({ maxComputationEditDistance: 0 });
    expect(evts[evts.length - 1].quitEarly).toBe(true);
  });

  it("inserts side-by-side alignment spacer view zones on the shorter side of each hunk", () => {
    const diff = track(createDiffEditor(null, { renderSideBySide: true }));
    // Hunk 1: pure insertion of 3 lines after line 1 -> 3-line spacer on original after line 1
    // Hunk 2: modification 2 orig -> 1 mod -> 1-line spacer on modified
    // Hunk 3: pure deletion of 2 orig lines -> 2-line spacer on modified
    const orig = track(
      new TextModel(
        ["L1", "L2", "oldA", "oldB", "L5", "del1", "del2", "L8"].join("\n"),
      ),
    );
    const mod = track(
      new TextModel(
        ["L1", "ins1", "ins2", "ins3", "L2", "newSingle", "L5", "L8"].join(
          "\n",
        ),
      ),
    );

    diff.setModel({ original: orig, modified: mod });

    const origZones = diff.getOriginalEditor().viewZones.getZones();
    const modZones = diff.getModifiedEditor().viewZones.getZones();

    expect(origZones).toHaveLength(1);
    expect(origZones[0].zone.afterLineNumber).toBe(1);
    expect(origZones[0].zone.heightInLines).toBe(3);
    const origData = origZones[0].zone.domNode as DiffSpacerZoneData;
    expect(origData).toEqual({
      kind: "diff-spacer",
      side: "original",
      lineCount: 3,
    });

    expect(modZones).toHaveLength(2);
    expect(modZones[0].zone.heightInLines).toBe(1);
    expect(modZones[1].zone.heightInLines).toBe(2);
    const modData0 = modZones[0].zone.domNode as DiffSpacerZoneData;
    expect(modData0).toEqual({
      kind: "diff-spacer",
      side: "modified",
      lineCount: 1,
    });

    // Test modification where modCount > origCount (1 orig -> 3 mod) -> spacer on original after originalEndLineNumber
    orig.setValue("top\nold1\nbottom");
    mod.setValue("top\nnew1\nnew2\nnew3\nbottom");
    const origZones2 = diff.getOriginalEditor().viewZones.getZones();
    expect(origZones2).toHaveLength(1);
    expect(origZones2[0].zone.afterLineNumber).toBe(2);
    expect(origZones2[0].zone.heightInLines).toBe(2);
    expect(diff.getModifiedEditor().viewZones.getZones()).toHaveLength(0);
  });

  it("inserts inline deleted-line view zones on modifiedEditor in inline mode (headless and DOM)", () => {
    const orig = track(
      new TextModel(["L1", "oldA", "oldB", "L4", "del1", "L6"].join("\n")),
    );
    const mod = track(
      new TextModel(["L1", "newA", "L4", "L6", "ins1"].join("\n")),
    );

    // Headless inline mode
    const diff = track(createDiffEditor(null, { renderSideBySide: false }));
    diff.setModel({ original: orig, modified: mod });

    expect(diff.getOriginalEditor().viewZones.getZones()).toHaveLength(0);
    const modZones = diff.getModifiedEditor().viewZones.getZones();
    // Hunk 1 (mod oldA,oldB -> newA): inline zone before line 2 (afterLineNumber: 1), height 2
    // Hunk 2 (del del1 after L4): inline zone after line 3 (afterLineNumber: 3), height 1
    // Hunk 3 (pure ins ins1): no inline deleted zone
    expect(modZones).toHaveLength(2);
    expect(modZones[0].zone.afterLineNumber).toBe(1);
    expect(modZones[0].zone.heightInLines).toBe(2);
    const inlineData0 = modZones[0].zone.domNode as DiffInlineDeletedZoneData;
    expect(inlineData0).toEqual({
      kind: "diff-inline-deleted",
      startLineNumber: 2,
      lines: ["oldA", "oldB"],
      text: "oldA\noldB",
    });

    expect(modZones[1].zone.afterLineNumber).toBe(3);
    expect(modZones[1].zone.heightInLines).toBe(1);
    const inlineData1 = modZones[1].zone.domNode as DiffInlineDeletedZoneData;
    expect(inlineData1.lines).toEqual(["del1"]);

    // DOM-hosted spacer & inline zones
    const { container } = createFakeHost(900, 400);
    const domDiff = track(
      createDiffEditor(container, { renderSideBySide: true }),
    );
    domDiff.setModel({ original: orig, modified: mod });
    const spacerEl = domDiff.getModifiedEditor().viewZones.getZones()[0].zone
      .domNode as FakeDOMElement;
    expect(spacerEl.getAttribute("data-four-diff-zone")).toBe("spacer");
    expect(spacerEl.className).toBe("four-editor-diff-spacer");

    domDiff.updateOptions({ renderSideBySide: false });
    const inlineEl = domDiff.getModifiedEditor().viewZones.getZones()[0].zone
      .domNode as FakeDOMElement;
    expect(inlineEl.getAttribute("data-four-diff-zone")).toBe("inline-deleted");
    expect(inlineEl.className).toBe("four-editor-diff-inline-deleted");
    expect(inlineEl.textContent).toBe("oldA\noldB");
  });

  it("clears state cleanly on setModel(null) and on external model disposal", () => {
    const diff = track(createDiffEditor(null));
    const orig = track(new TextModel("a\nb"));
    const mod = track(new TextModel("a\nc\nd"));

    diff.setModel({ original: orig, modified: mod });
    expect(diff.getLineChanges()).toHaveLength(1);
    expect(orig.getAllDecorations().length).toBeGreaterThan(0);

    diff.setModel(null);
    expect(diff.getModel()).toBeNull();
    expect(diff.getLineChanges()).toBeNull();
    expect(diff.getOriginalEditor().getModel()).toBeNull();
    expect(diff.getModifiedEditor().getModel()).toBeNull();
    expect(orig.getAllDecorations()).toEqual([]);
    expect(mod.getAllDecorations()).toEqual([]);
    expect(diff.getOriginalEditor().viewZones.getZones()).toEqual([]);
    expect(diff.getModifiedEditor().viewZones.getZones()).toEqual([]);

    // Setting null again is a no-op
    diff.setModel(null);

    // External disposal of original detaches cleanly
    const orig2 = new TextModel("x\ny");
    const mod2 = track(new TextModel("x\nz"));
    diff.setModel({ original: orig2, modified: mod2 });
    orig2.dispose();
    expect(diff.getModel()).toBeNull();

    // External disposal of modified detaches cleanly
    const orig3 = track(new TextModel("p\nq"));
    const mod3 = new TextModel("p\nr");
    diff.setModel({ original: orig3, modified: mod3 });
    mod3.dispose();
    expect(diff.getModel()).toBeNull();
  });
});

describe("DiffEditor — synchronized scrolling", () => {
  it("mirrors vertical and horizontal scroll between panes in side-by-side mode", () => {
    const diff = track(createDiffEditor(null, { syncScroll: true }));
    const longLine = "x".repeat(200);
    const lines = Array.from({ length: 80 }, (_, i) => `${longLine}-${i}`);
    const orig = track(new TextModel(lines.join("\n")));
    const mod = track(new TextModel(lines.join("\n")));

    diff.setModel({ original: orig, modified: mod });
    diff.layout({ width: 800, height: 200 });

    const origEditor = diff.getOriginalEditor();
    const modEditor = diff.getModifiedEditor();

    let origScrollEvents = 0;
    let modScrollEvents = 0;
    origEditor.onDidScrollChange(() => origScrollEvents++);
    modEditor.onDidScrollChange(() => modScrollEvents++);

    // Scroll original vertically -> modified follows
    origEditor.setScrollTop(240);
    expect(modEditor.getScrollTop()).toBe(240);
    expect(origScrollEvents).toBe(1);
    expect(modScrollEvents).toBe(1);

    // Scroll modified horizontally -> original follows
    modEditor.setScrollLeft(120);
    expect(origEditor.getScrollLeft()).toBe(120);
    expect(origScrollEvents).toBe(2);
    expect(modScrollEvents).toBe(2);

    // Scroll modified vertically -> original follows
    modEditor.setScrollTop(100);
    expect(origEditor.getScrollTop()).toBe(100);

    // Scroll original horizontally -> modified follows
    origEditor.setScrollLeft(40);
    expect(modEditor.getScrollLeft()).toBe(40);
  });

  it("does not mirror scroll when syncScroll is false or in inline mode", () => {
    const diff = track(createDiffEditor(null, { syncScroll: false }));
    const lines = Array.from({ length: 80 }, (_, i) => `line-${i}`);
    const orig = track(new TextModel(lines.join("\n")));
    const mod = track(new TextModel(lines.join("\n")));

    diff.setModel({ original: orig, modified: mod });
    diff.layout({ width: 800, height: 200 });

    diff.getOriginalEditor().setScrollTop(200);
    expect(diff.getModifiedEditor().getScrollTop()).toBe(0);

    diff.getModifiedEditor().setScrollTop(300);
    expect(diff.getOriginalEditor().getScrollTop()).toBe(200);

    // Enable syncScroll but switch to inline mode -> still no cross-pane sync
    diff.updateOptions({ syncScroll: true, renderSideBySide: false });
    diff.getModifiedEditor().setScrollTop(50);
    expect(diff.getOriginalEditor().getScrollTop()).toBe(200);
  });
});

describe("DiffEditor — goToDiff navigation", () => {
  it("navigates next and previous hunks with wrap-around and handles empty diffs", () => {
    const diff = track(createDiffEditor(null));
    expect(diff.goToDiff("next")).toBeNull();
    expect(diff.goToDiff("previous")).toBeNull();

    const base = Array.from({ length: 25 }, (_, i) => `line-${i + 1}`);
    const orig = track(new TextModel(base.join("\n")));
    const mod = track(new TextModel(base.join("\n")));
    diff.setModel({ original: orig, modified: mod });
    diff.layout({ width: 800, height: 150 });

    // Identical files -> null
    expect(diff.goToDiff("next")).toBeNull();
    expect(diff.goToDiff("previous")).toBeNull();

    // Introduce 3 hunks at lines 3, 12, and 22
    const modifiedLines = [...base];
    modifiedLines[2] = "CHANGED-3";
    modifiedLines[11] = "CHANGED-12";
    modifiedLines[21] = "CHANGED-22";
    mod.setValue(modifiedLines.join("\n"));

    const modEditor = diff.getModifiedEditor();
    modEditor.setPosition(new Position(1, 1));

    const h1 = diff.goToDiff("next");
    expect(h1?.modifiedStartLineNumber).toBe(3);
    expect(modEditor.getPosition()?.lineNumber).toBe(3);

    const h2 = diff.goToDiff("next");
    expect(h2?.modifiedStartLineNumber).toBe(12);
    expect(modEditor.getPosition()?.lineNumber).toBe(12);

    const h3 = diff.goToDiff("next");
    expect(h3?.modifiedStartLineNumber).toBe(22);
    expect(modEditor.getPosition()?.lineNumber).toBe(22);

    // Wrap forward -> back to line 3
    const wrapNext = diff.goToDiff("next");
    expect(wrapNext?.modifiedStartLineNumber).toBe(3);
    expect(modEditor.getPosition()?.lineNumber).toBe(3);

    // Wrap backward from line 3 -> jumps to line 22
    const wrapPrev = diff.goToDiff("previous");
    expect(wrapPrev?.modifiedStartLineNumber).toBe(22);
    expect(modEditor.getPosition()?.lineNumber).toBe(22);

    const prev2 = diff.goToDiff("previous");
    expect(prev2?.modifiedStartLineNumber).toBe(12);
    expect(modEditor.getPosition()?.lineNumber).toBe(12);

    // Pure deletion before line 1 clamps cursor to line 1
    orig.setValue("deleted-top\nkeep");
    mod.setValue("keep");
    const topDel = diff.goToDiff("next");
    expect(topDel?.modifiedEndLineNumber).toBe(0);
    expect(modEditor.getPosition()?.lineNumber).toBe(1);
  });
});

describe("DiffEditor — revertHunk", () => {
  it("reverts modification, pure insertion (middle & end), and pure deletion (middle & top) with undo", () => {
    const diff = track(createDiffEditor(null));
    expect(diff.revertHunk(0)).toBe(false);

    // 1. Modification hunk
    const orig = track(new TextModel("a\nold1\nold2\nd"));
    const mod = track(new TextModel("a\nnew1\nd"));
    diff.setModel({ original: orig, modified: mod });

    expect(diff.revertHunk(-1)).toBe(false);
    expect(diff.revertHunk(1)).toBe(false);
    expect(diff.revertHunk(0.5)).toBe(false);

    expect(diff.revertHunk(0)).toBe(true);
    expect(mod.getValue()).toBe("a\nold1\nold2\nd");
    expect(diff.getLineChanges()).toEqual([]);

    // Undoable!
    mod.undo();
    expect(mod.getValue()).toBe("a\nnew1\nd");
    expect(diff.getLineChanges()).toHaveLength(1);

    // 2. Pure insertion in the middle
    orig.setValue("a\nb");
    mod.setValue("a\nins1\nins2\nb");
    expect(diff.revertHunk(0)).toBe(true);
    expect(mod.getValue()).toBe("a\nb");
    expect(diff.getLineChanges()).toEqual([]);

    // 3. Pure insertion at the end of file
    orig.setValue("a\nb");
    mod.setValue("a\nb\ntail1\ntail2");
    expect(diff.revertHunk(0)).toBe(true);
    expect(mod.getValue()).toBe("a\nb");
    expect(diff.getLineChanges()).toEqual([]);

    // 4. Pure deletion in the middle
    orig.setValue("a\ndel1\ndel2\nb");
    mod.setValue("a\nb");
    expect(diff.revertHunk(0)).toBe(true);
    expect(mod.getValue()).toBe("a\ndel1\ndel2\nb");
    expect(diff.getLineChanges()).toEqual([]);

    // 5. Pure deletion at the very top (before line 1)
    orig.setValue("top1\ntop2\na");
    mod.setValue("a");
    expect(diff.revertHunk(0)).toBe(true);
    expect(mod.getValue()).toBe("top1\ntop2\na");
    expect(diff.getLineChanges()).toEqual([]);
  });

  it("refuses revertHunk when modified editor is readOnly", () => {
    const diff = track(createDiffEditor(null, { readOnly: true }));
    const orig = track(new TextModel("a\nold\nc"));
    const mod = track(new TextModel("a\nnew\nc"));
    diff.setModel({ original: orig, modified: mod });

    expect(diff.revertHunk(0)).toBe(false);
    expect(mod.getValue()).toBe("a\nnew\nc");
  });
});

describe("DiffEditor — hideUnchangedRegions", () => {
  it("collapses unchanged line ranges in both viewports and restores when disabled", () => {
    const lines = Array.from({ length: 40 }, (_, i) => `unchanged-${i + 1}`);
    const origLines = [...lines];
    const modLines = [...lines];
    modLines[1] = "MODIFIED-TOP";
    modLines[38] = "MODIFIED-BOTTOM";

    const orig = track(new TextModel(origLines.join("\n")));
    const mod = track(new TextModel(modLines.join("\n")));

    const diff = track(
      createDiffEditor(null, {
        hideUnchangedRegions: {
          enabled: true,
          contextLineCount: 2,
          minimumLineCount: 4,
          revealLineCount: 10,
        },
      }),
    );
    diff.setModel({ original: orig, modified: mod });

    const regions = diff.getUnchangedRegions();
    expect(regions).toHaveLength(1);
    expect(regions[0]).toEqual({
      originalStartLineNumber: 5,
      originalEndLineNumber: 36,
      modifiedStartLineNumber: 5,
      modifiedEndLineNumber: 36,
    });

    // Both viewports should hide 32 lines (40 - 32 = 8 visible view lines)
    expect(diff.getOriginalEditor().viewport!.getTotalViewLineCount()).toBe(8);
    expect(diff.getModifiedEditor().viewport!.getTotalViewLineCount()).toBe(8);

    // Updating hideUnchangedRegions sub-options preserves untouched sub-fields and recomputes
    diff.updateOptions({
      hideUnchangedRegions: { contextLineCount: 5 },
    });
    expect(diff.getDiffOptions().hideUnchangedRegions.enabled).toBe(true);
    expect(diff.getDiffOptions().hideUnchangedRegions.revealLineCount).toBe(10);
    expect(diff.getUnchangedRegions()[0]).toEqual({
      originalStartLineNumber: 8,
      originalEndLineNumber: 33,
      modifiedStartLineNumber: 8,
      modifiedEndLineNumber: 33,
    });

    diff.updateOptions({
      hideUnchangedRegions: { revealLineCount: 15 },
    });
    expect(diff.getDiffOptions().hideUnchangedRegions.revealLineCount).toBe(15);

    diff.updateOptions({
      hideUnchangedRegions: { minimumLineCount: 30 },
    });
    expect(diff.getUnchangedRegions()).toEqual([]);
    expect(diff.getOriginalEditor().viewport!.getTotalViewLineCount()).toBe(40);

    // Disable hideUnchangedRegions explicitly
    diff.updateOptions({
      hideUnchangedRegions: { enabled: false, minimumLineCount: 4 },
    });
    expect(diff.getUnchangedRegions()).toEqual([]);
    expect(diff.getOriginalEditor().viewport!.getTotalViewLineCount()).toBe(40);
    expect(diff.getModifiedEditor().viewport!.getTotalViewLineCount()).toBe(40);
  });
});

describe("DiffEditor — focus, view state, option forwarding, and disposal", () => {
  it("focuses modified editor and saves/restores independent view state for both panes", () => {
    const diff = track(createDiffEditor(null));
    const lines = Array.from({ length: 60 }, (_, i) => `row-${i + 1}`);
    const orig = track(new TextModel(lines.join("\n")));
    const mod = track(new TextModel(lines.join("\n")));

    diff.setModel({ original: orig, modified: mod });
    diff.layout({ width: 800, height: 200 });

    diff.focus();
    expect(diff.getModifiedEditor().hasTextFocus()).toBe(true);

    diff.getOriginalEditor().setPosition(new Position(10, 3));
    diff.getModifiedEditor().setPosition(new Position(25, 4));
    diff.updateOptions({ syncScroll: false });
    diff.getOriginalEditor().setScrollTop(100);
    diff.getModifiedEditor().setScrollTop(300);

    const saved = diff.saveViewState();
    expect(saved.original?.cursorState[0].positionLineNumber).toBe(10);
    expect(saved.modified?.cursorState[0].positionLineNumber).toBe(25);
    expect(saved.original?.scrollTop).toBe(100);
    expect(saved.modified?.scrollTop).toBe(300);

    // Move away and re-enable syncScroll, then restoreViewState should restore both independently
    diff.updateOptions({ syncScroll: true });
    diff.getOriginalEditor().setPosition(new Position(1, 1));
    diff.getModifiedEditor().setPosition(new Position(1, 1));
    diff.getModifiedEditor().setScrollTop(0);

    diff.restoreViewState(null);
    diff.restoreViewState(saved);

    expect(diff.getOriginalEditor().getPosition()?.lineNumber).toBe(10);
    expect(diff.getModifiedEditor().getPosition()?.lineNumber).toBe(25);
    expect(diff.getOriginalEditor().getScrollTop()).toBe(100);
    expect(diff.getModifiedEditor().getScrollTop()).toBe(300);
  });

  it("forwards base editor options while binding originalEditor.readOnly to !originalEditable", () => {
    const diff = track(createDiffEditor(null));
    diff.updateOptions({
      tabSize: 2,
      readOnly: true,
      originalEditable: true,
    });

    expect(diff.getOriginalEditor().getOption("tabSize")).toBe(2);
    expect(diff.getModifiedEditor().getOption("tabSize")).toBe(2);
    expect(diff.getOriginalEditor().getOption("readOnly")).toBe(false);
    expect(diff.getModifiedEditor().getOption("readOnly")).toBe(true);

    diff.updateOptions({ originalEditable: false });
    expect(diff.getOriginalEditor().getOption("readOnly")).toBe(true);
  });

  it("disposes idempotently, preserves caller-owned models, and no-ops afterward", () => {
    const orig = track(new TextModel("a\nb"));
    const mod = track(new TextModel("a\nc\nd"));
    const diff = createDiffEditor(null);
    diff.setModel({ original: orig, modified: mod });

    const onDispose = vi.fn();
    diff.onDidDispose(onDispose);

    diff.dispose();
    diff.dispose();

    expect(onDispose).toHaveBeenCalledTimes(1);
    expect(diff.isDisposed()).toBe(true);
    expect(diff.getOriginalEditor().isDisposed()).toBe(true);
    expect(diff.getModifiedEditor().isDisposed()).toBe(true);

    // Caller-owned models remain alive and free of diff decorations!
    expect(orig.isDisposed()).toBe(false);
    expect(mod.isDisposed()).toBe(false);
    expect(orig.getAllDecorations()).toEqual([]);
    expect(mod.getAllDecorations()).toEqual([]);

    // Post-dispose operations safely no-op
    diff.layout({ width: 500, height: 500 });
    diff.setModel({ original: orig, modified: mod });
    diff.updateOptions({ renderSideBySide: false });
    diff.focus();
    expect(diff.recomputeDiff()).toBeNull();
    expect(diff.goToDiff("next")).toBeNull();
    expect(diff.revertHunk(0)).toBe(false);
    expect(diff.saveViewState()).toEqual({ original: null, modified: null });
    diff.restoreViewState({ original: null, modified: null });
  });
});

describe("editor namespace facade", () => {
  it("exposes Monaco-familiar create, createDiffEditor, model, theme, marker, and tokenize helpers", async () => {
    const mod = await import("../src/editor/index.js");
    const m = track(mod.editor.createModel("const x = 1;", "typescript"));
    expect(mod.editor.getModel(m.uri)).toBe(m);
    const ed = track(mod.editor.create(null, { model: m }));
    expect(ed.getValue()).toBe("const x = 1;");
    const df = track(mod.editor.createDiffEditor(null));
    expect(df.getOriginalEditor()).toBeDefined();
    expect(mod.editor.tokenize("const x = 1;", "typescript").length).toBe(1);
    expect(mod.editor.getTheme("vs-dark").isDark).toBe(true);
  });
});
