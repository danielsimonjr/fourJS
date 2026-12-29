import { afterEach, describe, expect, it } from "vitest";

import {
  installAccessibilityMirror,
  type AccessibilityMirror,
  type DocumentLike,
  type ElementLike,
} from "../src/accessibility.js";
import {
  DEFAULT_EDITOR_ARIA_LABEL,
  DEFAULT_SCREEN_READER_PAGE_SIZE,
  EditorAccessibilityController,
  MAX_ANNOUNCEMENT_HISTORY,
  type AccessibilityAnnouncement,
} from "../src/editor/accessibility.js";
import type { IMarker } from "../src/editor/markers.js";
import { TextModel } from "../src/editor/text-model.js";
import { ThemeService } from "../src/editor/themes.js";
import {
  EndOfLineSequence,
  MarkerSeverity,
  Selection,
  Uri,
} from "../src/editor/types.js";
import { Panel } from "../src/panel.js";

class FakeElement implements ElementLike {
  readonly tagName: string;
  id = "";
  tabIndex = 0;
  disabled = false;
  checked = false;
  type = "";
  style: Record<string, string | undefined> = {};
  parentNode: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly #document: FakeDocument;

  constructor(tagName: string, document: FakeDocument) {
    this.tagName = tagName;
    this.#document = document;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "id") {
      this.id = value;
      this.#document.register(this);
    }
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    if (child.parentNode !== null) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.children.push(child);
    if (child.id !== "") {
      this.#document.register(child);
    }
    return child;
  }

  removeChild(child: FakeElement): FakeElement {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
    }
    child.parentNode = null;
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
    this.#document.unregister(this);
  }
}

class FakeDocument implements DocumentLike {
  readonly body: FakeElement;
  readonly #byId = new Map<string, FakeElement>();

  constructor() {
    this.body = new FakeElement("body", this);
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }

  getElementById(id: string): FakeElement | null {
    return this.#byId.get(id) ?? null;
  }

  register(el: FakeElement): void {
    if (el.id !== "") {
      this.#byId.set(el.id, el);
    }
  }

  unregister(el: FakeElement): void {
    if (el.id !== "") {
      this.#byId.delete(el.id);
    }
    for (const child of el.children) {
      this.unregister(child);
    }
  }
}

function makeMarker(
  lineNumber: number,
  severity: MarkerSeverity,
  message: string,
  endLineNumber = lineNumber,
): IMarker {
  return {
    owner: "ts",
    resource: Uri.parse("inmemory://model/test"),
    severity,
    message,
    startLineNumber: lineNumber,
    startColumn: 1,
    endLineNumber,
    endColumn: 5,
  };
}

describe("EditorAccessibilityController", () => {
  const activeMirrors: AccessibilityMirror[] = [];

  afterEach(() => {
    while (activeMirrors.length > 0) {
      activeMirrors.pop()?.dispose();
    }
  });

  describe("screen reader mode & accessibilitySupport", () => {
    it("resolves auto, on, and off modes and emits onDidChangeAccessibilitySupport", () => {
      const controller = new EditorAccessibilityController();
      const events: boolean[] = [];
      const sub = controller.onDidChangeAccessibilitySupport((enabled) => {
        events.push(enabled);
      });

      expect(controller.isScreenReaderOptimized()).toBe(false);

      // In "auto" mode, detection drives optimization.
      controller.setScreenReaderDetected(true);
      expect(controller.isScreenReaderOptimized()).toBe(true);
      expect(events).toEqual([true]);

      // Setting the same detection value does not re-emit.
      controller.setScreenReaderDetected(true);
      expect(events).toEqual([true]);

      controller.setScreenReaderDetected(false);
      expect(controller.isScreenReaderOptimized()).toBe(false);
      expect(events).toEqual([true, false]);

      // Forced "on" ignores screenReaderDetected = false.
      controller.updateOptions({ accessibilitySupport: "on" });
      expect(controller.isScreenReaderOptimized()).toBe(true);
      expect(events).toEqual([true, false, true]);

      controller.setScreenReaderDetected(false);
      expect(controller.isScreenReaderOptimized()).toBe(true);
      expect(events).toEqual([true, false, true]);

      // Forced "off" ignores screenReaderDetected = true.
      controller.updateOptions({
        accessibilitySupport: "off",
        screenReaderDetected: true,
      });
      expect(controller.isScreenReaderOptimized()).toBe(false);
      expect(events).toEqual([true, false, true, false]);

      controller.setScreenReaderDetected(true);
      expect(controller.isScreenReaderOptimized()).toBe(false);
      expect(events).toEqual([true, false, true, false]);

      // Returning to "auto" picks up the previously stored detected state (true).
      controller.updateOptions({ accessibilitySupport: "auto" });
      expect(controller.isScreenReaderOptimized()).toBe(true);
      expect(events).toEqual([true, false, true, false, true]);

      sub.dispose();
      controller.dispose();
    });

    it("honors initial accessibilitySupport and screenReaderDetected options", () => {
      const autoDetected = new EditorAccessibilityController({
        accessibilitySupport: "auto",
        screenReaderDetected: true,
      });
      expect(autoDetected.isScreenReaderOptimized()).toBe(true);
      autoDetected.dispose();

      const forcedOn = new EditorAccessibilityController({
        accessibilitySupport: "on",
        screenReaderDetected: false,
      });
      expect(forcedOn.isScreenReaderOptimized()).toBe(true);
      forcedOn.dispose();

      const forcedOff = new EditorAccessibilityController({
        accessibilitySupport: "off",
        screenReaderDetected: true,
      });
      expect(forcedOff.isScreenReaderOptimized()).toBe(false);
      forcedOff.dispose();
    });
  });

  describe("getAriaAttributes & toWidgetAccessibility", () => {
    it("produces standard and screen-reader ARIA snapshots across readOnly and suggest states", () => {
      const controller = new EditorAccessibilityController();

      // Default editable, non-screen-reader state.
      const initial = controller.getAriaAttributes();
      expect(initial).toEqual({
        role: "code",
        ariaMultiline: "true",
        ariaReadonly: "false",
        ariaLabel: DEFAULT_EDITOR_ARIA_LABEL,
        ariaAutocomplete: "list",
        ariaActiveDescendant: null,
        ariaDescription: "Code editor. Press Alt+F1 for Accessibility Options.",
        ariaHasPopup: "false",
      });

      // Suggest popup open with active descendant.
      const withSuggest = controller.getAriaAttributes({
        suggestVisible: true,
        activeDescendantId: "suggest-item-2",
      });
      expect(withSuggest.ariaHasPopup).toBe("listbox");
      expect(withSuggest.ariaAutocomplete).toBe("both");
      expect(withSuggest.ariaActiveDescendant).toBe("suggest-item-2");

      // Suggest explicitly hidden suppresses active descendant.
      const suggestHidden = controller.getAriaAttributes({
        suggestVisible: false,
        activeDescendantId: "suggest-item-2",
      });
      expect(suggestHidden.ariaHasPopup).toBe("false");
      expect(suggestHidden.ariaActiveDescendant).toBeNull();

      // Empty activeDescendantId normalizes to null; omitted suggestVisible passes through valid ID.
      expect(
        controller.getAriaAttributes({
          suggestVisible: true,
          activeDescendantId: "",
        }).ariaActiveDescendant,
      ).toBeNull();
      expect(
        controller.getAriaAttributes({
          activeDescendantId: "popup-option-0",
        }).ariaActiveDescendant,
      ).toBe("popup-option-0");

      // Read-only disables autocomplete and updates description.
      controller.updateOptions({ readOnly: true, ariaLabel: "Shader source" });
      const readOnlyAttrs = controller.getAriaAttributes({
        suggestVisible: true,
      });
      expect(readOnlyAttrs.ariaReadonly).toBe("true");
      expect(readOnlyAttrs.ariaAutocomplete).toBe("none");
      expect(readOnlyAttrs.ariaLabel).toBe("Shader source");
      expect(readOnlyAttrs.ariaDescription).toBe("Read-only code editor.");

      // Screen-reader mode switches role to "textbox" and updates descriptions.
      controller.updateOptions({ accessibilitySupport: "on" });
      expect(controller.getAriaAttributes().role).toBe("textbox");
      expect(controller.getAriaAttributes().ariaDescription).toBe(
        "Read-only code editor (screen reader optimized).",
      );

      controller.updateOptions({ readOnly: false });
      expect(controller.getAriaAttributes().role).toBe("textbox");
      expect(controller.getAriaAttributes().ariaDescription).toBe(
        "Code editor (screen reader optimized). Press Alt+F1 for Accessibility Options.",
      );

      controller.dispose();
    });

    it("exports WidgetAccessibility that projects natively via installAccessibilityMirror", () => {
      const controller = new EditorAccessibilityController({
        ariaLabel: "TypeScript editor",
        accessibilitySupport: "on",
      });

      const widgetA11y = controller.toWidgetAccessibility();
      expect(widgetA11y.role).toBe("textbox");
      expect(widgetA11y.label).toBe("TypeScript editor");
      expect(widgetA11y.description).toContain("screen reader optimized");
      expect(widgetA11y.tabIndex).toBe(0);

      const panel = new Panel({ accessibility: widgetA11y });
      const doc = new FakeDocument();
      const mirror = installAccessibilityMirror(panel, { document: doc });
      activeMirrors.push(mirror);

      const projected = mirror.elementFor(panel) as FakeElement | undefined;
      expect(projected).toBeDefined();
      expect(projected?.getAttribute("role")).toBe("textbox");
      expect(projected?.getAttribute("aria-label")).toBe("TypeScript editor");
      expect(projected?.getAttribute("aria-description")).toBe(
        widgetA11y.description,
      );
      expect(projected?.getAttribute("tabindex")).toBe("0");

      controller.dispose();
    });
  });

  describe("computeScreenReaderPage", () => {
    it("handles empty documents cleanly", () => {
      const controller = new EditorAccessibilityController();
      const model = new TextModel("");
      const page = controller.computeScreenReaderPage(
        model,
        new Selection(1, 1, 1, 1),
      );

      expect(page).toEqual({
        startLineNumber: 1,
        endLineNumber: 1,
        value: "",
        selectionStart: 0,
        selectionEnd: 0,
        pageIndex: 0,
        totalPages: 1,
      });

      model.dispose();
      controller.dispose();
    });

    it("computes exact UTF-16 offsets for collapsed, LTR, and RTL selections on small files", () => {
      const controller = new EditorAccessibilityController();
      const model = new TextModel("alpha\nbeta\ngamma");

      // Collapsed cursor at line 2, column 3 ("be|ta").
      const caretPage = controller.computeScreenReaderPage(
        model,
        new Selection(2, 3, 2, 3),
      );
      expect(caretPage.startLineNumber).toBe(1);
      expect(caretPage.endLineNumber).toBe(3);
      expect(caretPage.pageIndex).toBe(0);
      expect(caretPage.totalPages).toBe(1);
      expect(caretPage.value).toBe("alpha\nbeta\ngamma");
      expect(caretPage.selectionStart).toBe(8);
      expect(caretPage.selectionEnd).toBe(8);

      // LTR selection: (1, 2) -> (3, 3) => "lpha\nbeta\nga".
      const ltrPage = controller.computeScreenReaderPage(
        model,
        new Selection(1, 2, 3, 3),
      );
      expect(ltrPage.selectionStart).toBe(1);
      expect(ltrPage.selectionEnd).toBe(13);
      expect(
        ltrPage.value.slice(ltrPage.selectionStart, ltrPage.selectionEnd),
      ).toBe("lpha\nbeta\nga");

      // RTL selection: anchor (3, 3) -> cursor (1, 2) produces ordered offsets.
      const rtlPage = controller.computeScreenReaderPage(
        model,
        new Selection(3, 3, 1, 2),
      );
      expect(rtlPage.selectionStart).toBe(1);
      expect(rtlPage.selectionEnd).toBe(13);
      expect(
        rtlPage.value.slice(rtlPage.selectionStart, rtlPage.selectionEnd),
      ).toBe("lpha\nbeta\nga");

      model.dispose();
      controller.dispose();
    });

    it("windows 2,000-line files into bounded 500-line pages and clamps cross-page selections", () => {
      const lines: string[] = [];
      for (let i = 1; i <= 2000; i++) {
        lines.push(`line-${String(i)}`);
      }
      const model = new TextModel(lines.join("\n"));
      const controller = new EditorAccessibilityController();
      expect(DEFAULT_SCREEN_READER_PAGE_SIZE).toBe(500);

      // Page 0: line 1..500.
      const page0 = controller.computeScreenReaderPage(
        model,
        new Selection(500, 1, 500, 5),
      );
      expect(page0.pageIndex).toBe(0);
      expect(page0.totalPages).toBe(4);
      expect(page0.startLineNumber).toBe(1);
      expect(page0.endLineNumber).toBe(500);
      expect(page0.value.slice(page0.selectionStart, page0.selectionEnd)).toBe(
        "line",
      );

      // Page 1: line 501..1000.
      const page1 = controller.computeScreenReaderPage(
        model,
        new Selection(501, 1, 501, 9),
      );
      expect(page1.pageIndex).toBe(1);
      expect(page1.startLineNumber).toBe(501);
      expect(page1.endLineNumber).toBe(1000);
      expect(page1.selectionStart).toBe(0);
      expect(page1.value.slice(page1.selectionStart, page1.selectionEnd)).toBe(
        "line-501",
      );

      // Page 3: line 1501..2000.
      const page3 = controller.computeScreenReaderPage(
        model,
        new Selection(1750, 6, 1750, 10),
      );
      expect(page3.pageIndex).toBe(3);
      expect(page3.startLineNumber).toBe(1501);
      expect(page3.endLineNumber).toBe(2000);
      expect(page3.value.slice(page3.selectionStart, page3.selectionEnd)).toBe(
        "1750",
      );

      // LTR selection crossing page boundary (490 -> 510): cursor on line 510 => page 1, start clamped to 0.
      const crossLtr = controller.computeScreenReaderPage(
        model,
        new Selection(490, 2, 510, 5),
      );
      expect(crossLtr.pageIndex).toBe(1);
      expect(crossLtr.startLineNumber).toBe(501);
      expect(crossLtr.endLineNumber).toBe(1000);
      expect(crossLtr.selectionStart).toBe(0);
      expect(
        crossLtr.value
          .slice(crossLtr.selectionStart, crossLtr.selectionEnd)
          .startsWith("line-501\n"),
      ).toBe(true);
      expect(
        crossLtr.value
          .slice(crossLtr.selectionStart, crossLtr.selectionEnd)
          .endsWith("\nline"),
      ).toBe(true);

      // RTL selection crossing page boundary (anchor 510 -> cursor 490): cursor on line 490 => page 0, end clamped to page end.
      const crossRtl = controller.computeScreenReaderPage(
        model,
        new Selection(510, 5, 490, 1),
      );
      expect(crossRtl.pageIndex).toBe(0);
      expect(crossRtl.startLineNumber).toBe(1);
      expect(crossRtl.endLineNumber).toBe(500);
      expect(crossRtl.selectionEnd).toBe(crossRtl.value.length);
      expect(
        crossRtl.value
          .slice(crossRtl.selectionStart, crossRtl.selectionEnd)
          .startsWith("line-490\n"),
      ).toBe(true);
      expect(
        crossRtl.value
          .slice(crossRtl.selectionStart, crossRtl.selectionEnd)
          .endsWith("\nline-500"),
      ).toBe(true);

      model.dispose();
      controller.dispose();
    });

    it("normalizes custom pageSize values and CRLF models", () => {
      const model = new TextModel(
        "one\r\ntwo\r\nthree\r\nfour",
        "plaintext",
        undefined,
        {
          defaultEOL: EndOfLineSequence.CRLF,
        },
      );

      const controller = new EditorAccessibilityController({ pageSize: 2 });
      const page = controller.computeScreenReaderPage(
        model,
        new Selection(3, 1, 4, 5),
      );
      expect(page.pageIndex).toBe(1);
      expect(page.totalPages).toBe(2);
      expect(page.startLineNumber).toBe(3);
      expect(page.endLineNumber).toBe(4);
      expect(page.value).toBe("three\nfour");
      expect(page.selectionStart).toBe(0);
      expect(page.selectionEnd).toBe(10);

      // Zero or negative pageSize clamps to 1.
      controller.updateOptions({ pageSize: 0 });
      const singleLinePage = controller.computeScreenReaderPage(
        model,
        new Selection(2, 1, 2, 4),
      );
      expect(singleLinePage.startLineNumber).toBe(2);
      expect(singleLinePage.endLineNumber).toBe(2);
      expect(singleLinePage.totalPages).toBe(4);
      expect(singleLinePage.value).toBe("two");

      // Non-finite pageSize falls back to default (500).
      controller.updateOptions({ pageSize: Number.NaN });
      const fallbackPage = controller.computeScreenReaderPage(
        model,
        new Selection(1, 1, 1, 1),
      );
      expect(fallbackPage.totalPages).toBe(1);
      expect(fallbackPage.endLineNumber).toBe(4);

      model.dispose();
      controller.dispose();
    });
  });

  describe("live region announcements & convenience announcers", () => {
    it("records announcements with monotonic IDs, caps history at 50, emits events, and supports clear", () => {
      const controller = new EditorAccessibilityController();
      const received: AccessibilityAnnouncement[] = [];
      const sub = controller.onDidAnnounce((entry) => {
        received.push(entry);
      });

      const first = controller.announce("Editor focused");
      expect(first).toEqual({
        id: 1,
        message: "Editor focused",
        politeness: "polite",
      });

      const urgent = controller.announce("Read-only file", "assertive");
      expect(urgent).toEqual({
        id: 2,
        message: "Read-only file",
        politeness: "assertive",
      });
      expect(received).toEqual([first, urgent]);

      // Exceed MAX_ANNOUNCEMENT_HISTORY (50).
      for (let i = 3; i <= 65; i++) {
        controller.announce(`msg-${String(i)}`);
      }
      const history = controller.getAnnouncements();
      expect(history).toHaveLength(MAX_ANNOUNCEMENT_HISTORY);
      expect(history[0].id).toBe(16);
      expect(history[history.length - 1].id).toBe(65);

      // Returned snapshot is a defensive copy.
      const snapshotCopy = history as AccessibilityAnnouncement[];
      snapshotCopy.pop();
      expect(controller.getAnnouncements()).toHaveLength(
        MAX_ANNOUNCEMENT_HISTORY,
      );

      // clearAnnouncements empties history without resetting monotonic IDs.
      controller.clearAnnouncements();
      expect(controller.getAnnouncements()).toHaveLength(0);
      const next = controller.announce("After clear");
      expect(next.id).toBe(66);
      expect(controller.getAnnouncements()).toEqual([next]);

      sub.dispose();
      controller.dispose();
    });

    it("announces cursor positions with line contents, blank lines, and diagnostic markers", () => {
      const controller = new EditorAccessibilityController();
      const model = new TextModel(
        [
          "const a = 1",
          "",
          "const x = 1;",
          "let y = 2",
          "function demo() {}",
        ].join("\n"),
      );

      // Plain line without markers.
      const plain = controller.announceCursorPosition(model, {
        lineNumber: 3,
        column: 5,
      });
      expect(plain.message).toBe("Line 3, Column 5: const x = 1;");
      expect(plain.politeness).toBe("polite");

      // Blank line.
      const blank = controller.announceCursorPosition(model, {
        lineNumber: 2,
        column: 1,
      });
      expect(blank.message).toBe("Line 2, Column 1: blank");

      // Single error marker on line ending with semicolon.
      const withError = controller.announceCursorPosition(
        model,
        { lineNumber: 3, column: 5 },
        [
          makeMarker(3, MarkerSeverity.Error, "Unexpected token"),
          makeMarker(5, MarkerSeverity.Warning, "Ignored on other line"),
        ],
      );
      expect(withError.message).toBe(
        "Line 3, Column 5: const x = 1; 1 error: Unexpected token",
      );

      // Multiple mixed-severity markers on a line without trailing punctuation.
      const mixed = controller.announceCursorPosition(
        model,
        { lineNumber: 4, column: 1 },
        [
          makeMarker(4, MarkerSeverity.Hint, "Consider const"),
          makeMarker(4, MarkerSeverity.Info, "Inferred number"),
          makeMarker(4, MarkerSeverity.Warning, "Unused variable"),
          makeMarker(4, MarkerSeverity.Warning, "Shadowed binding"),
          makeMarker(4, MarkerSeverity.Error, "Type mismatch"),
          makeMarker(4, MarkerSeverity.Error, "Cannot assign"),
          makeMarker(4, MarkerSeverity.Info, "Second info"),
          makeMarker(4, MarkerSeverity.Hint, "Second hint"),
        ],
      );
      expect(mixed.message).toBe(
        "Line 4, Column 1: let y = 2; 2 errors, 2 warnings, 2 infos, 2 hints: Type mismatch",
      );

      // Singular warning, info, and hint counts, plus markers array with no match on current line.
      const singleWarn = controller.announceCursorPosition(
        model,
        { lineNumber: 1, column: 1 },
        [
          makeMarker(1, MarkerSeverity.Warning, "Unused a"),
          makeMarker(1, MarkerSeverity.Info, "Info a"),
          makeMarker(1, MarkerSeverity.Hint, "Hint a"),
        ],
      );
      expect(singleWarn.message).toBe(
        "Line 1, Column 1: const a = 1; 1 warning, 1 info, 1 hint: Unused a",
      );

      const noLineMatch = controller.announceCursorPosition(
        model,
        { lineNumber: 5, column: 1 },
        [makeMarker(1, MarkerSeverity.Error, "Elsewhere")],
      );
      expect(noLineMatch.message).toBe("Line 5, Column 1: function demo() {}");

      model.dispose();
      controller.dispose();
    });

    it("announces fold state, find results, and IntelliSense suggestions", () => {
      const controller = new EditorAccessibilityController();

      expect(controller.announceFoldState(10, true).message).toBe(
        "Line 10 collapsed",
      );
      expect(controller.announceFoldState(10, false).message).toBe(
        "Line 10 expanded",
      );

      expect(controller.announceFindResult(0, 0, "needle").message).toBe(
        'No results for "needle"',
      );
      expect(controller.announceFindResult(0, 0, "").message).toBe(
        "No results",
      );
      expect(controller.announceFindResult(-1, 1, "one").message).toBe(
        '1 result for "one"',
      );
      expect(controller.announceFindResult(-1, 4, "many").message).toBe(
        '4 results for "many"',
      );
      expect(controller.announceFindResult(0, 5, "foo").message).toBe(
        'Result 1 of 5 for "foo"',
      );
      expect(controller.announceFindResult(4, 5, "").message).toBe(
        "Result 5 of 5",
      );

      expect(
        controller.announceSuggestion("forEach", 0, 10, "Method").message,
      ).toBe("forEach, Method, 1 of 10");
      expect(controller.announceSuggestion("map", 2, 10).message).toBe(
        "map, 3 of 10",
      );
      expect(controller.announceSuggestion("filter", 0, 0, "  ").message).toBe(
        "filter",
      );
      expect(
        controller.announceSuggestion("reduce", 0, 0, "Function").message,
      ).toBe("reduce, Function");

      controller.dispose();
    });
  });

  describe("high-contrast theme synchronization, reduced motion, and disposal", () => {
    it("switches to hc-black / hc-light and restores the previous theme on toggle off", () => {
      const themeService = new ThemeService();
      const controller = new EditorAccessibilityController({}, themeService);

      // Starting from "vs".
      expect(themeService.getThemeName()).toBe("vs");
      expect(controller.isHighContrast()).toBe(false);

      // Omitting preferDark defaults to preferDarkHighContrast (true -> hc-black).
      expect(controller.syncHighContrast(true)).toBe("hc-black");
      expect(themeService.getThemeName()).toBe("hc-black");
      expect(controller.isHighContrast()).toBe(true);

      // Switching dark->light HC preserves original "vs" for later restoration.
      expect(controller.syncHighContrast(true, false)).toBe("hc-light");
      expect(themeService.getThemeName()).toBe("hc-light");

      expect(controller.syncHighContrast(false)).toBe("vs");
      expect(themeService.getThemeName()).toBe("vs");
      expect(controller.isHighContrast()).toBe(false);

      // Starting from "vs-dark" restores "vs-dark".
      themeService.setTheme("vs-dark");
      expect(controller.syncHighContrast(true, false)).toBe("hc-light");
      expect(themeService.getThemeName()).toBe("hc-light");
      expect(controller.syncHighContrast(false)).toBe("vs-dark");
      expect(themeService.getThemeName()).toBe("vs-dark");

      // Disabling HC when already on a non-HC theme is a safe no-op.
      expect(controller.syncHighContrast(false)).toBe("vs-dark");

      // Starting directly in a high-contrast theme falls back to matching polarity.
      themeService.setTheme("hc-black");
      expect(controller.isHighContrast()).toBe(true);
      expect(controller.syncHighContrast(false)).toBe("vs-dark");

      themeService.setTheme("hc-light");
      expect(controller.syncHighContrast(false)).toBe("vs");

      controller.dispose();
      themeService.dispose();
    });

    it("supports initial highContrast option, updateOptions HC sync, and operation without ThemeService", () => {
      const themeService = new ThemeService();
      themeService.setTheme("vs-dark");

      const controllerWithTheme = new EditorAccessibilityController(
        { highContrast: true, preferDarkHighContrast: false },
        themeService,
      );
      expect(themeService.getThemeName()).toBe("hc-light");
      expect(controllerWithTheme.isHighContrast()).toBe(true);

      // Updating preferDarkHighContrast while HC is active switches to hc-black.
      controllerWithTheme.updateOptions({ preferDarkHighContrast: true });
      expect(themeService.getThemeName()).toBe("hc-black");

      // Disabling via updateOptions restores "vs-dark".
      controllerWithTheme.updateOptions({ highContrast: false });
      expect(themeService.getThemeName()).toBe("vs-dark");
      expect(controllerWithTheme.isHighContrast()).toBe(false);

      controllerWithTheme.dispose();
      themeService.dispose();

      // Controller without ThemeService tracks flag and returns null.
      const standalone = new EditorAccessibilityController();
      expect(standalone.isHighContrast()).toBe(false);
      expect(standalone.syncHighContrast(true, true)).toBeNull();
      expect(standalone.isHighContrast()).toBe(true);
      expect(standalone.syncHighContrast(false)).toBeNull();
      expect(standalone.isHighContrast()).toBe(false);
      standalone.dispose();
    });

    it("queries @fourjs/ui prefersReducedMotion() dynamically", () => {
      const controller = new EditorAccessibilityController();
      expect(controller.isReducedMotion()).toBe(false);

      const panel = new Panel({
        accessibility: controller.toWidgetAccessibility(),
      });
      const doc = new FakeDocument();
      const mirror = installAccessibilityMirror(panel, {
        document: doc,
        reducedMotion: true,
      });
      activeMirrors.push(mirror);

      expect(controller.isReducedMotion()).toBe(true);

      mirror.dispose();
      activeMirrors.pop();
      expect(controller.isReducedMotion()).toBe(false);

      controller.dispose();
    });

    it("handles dispose idempotently and silences subsequent events and history writes", () => {
      const controller = new EditorAccessibilityController();
      const announcements: AccessibilityAnnouncement[] = [];
      const supportChanges: boolean[] = [];

      controller.onDidAnnounce((entry) => {
        announcements.push(entry);
      });
      controller.onDidChangeAccessibilitySupport((enabled) => {
        supportChanges.push(enabled);
      });

      controller.announce("Before dispose");
      expect(controller.getAnnouncements()).toHaveLength(1);

      controller.dispose();
      controller.dispose();

      expect(controller.getAnnouncements()).toHaveLength(0);

      const after = controller.announce("After dispose");
      expect(after.id).toBe(2);
      expect(controller.getAnnouncements()).toHaveLength(0);
      expect(announcements).toHaveLength(1);

      controller.setScreenReaderDetected(true);
      controller.updateOptions({ accessibilitySupport: "on" });
      expect(supportChanges).toHaveLength(0);
    });
  });
});
