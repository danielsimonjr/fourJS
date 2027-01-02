import { SceneKeyEvent, dispatchKeyEvent } from "@fourjs/input";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CodeEditor,
  createEditor,
  type CodeEditorServices,
  type ICodeEditorViewState,
  type IConfigurationChangedEvent,
  type IEditorMouseEvent,
  type IModelChangedEvent,
} from "../src/editor/index.js";
import { MemoryClipboardAdapter } from "../src/editor/index.js";
import { KeyCode, KeyMod, type KeyEventLike } from "../src/editor/index.js";
import {
  CodeActionKind,
  CompletionItemInsertTextRule,
  CompletionItemKind,
  LanguageRegistry,
} from "../src/editor/index.js";
import { MarkerService } from "../src/editor/index.js";
import { ModelRegistry, TextModel } from "../src/editor/index.js";
import { ThemeService } from "../src/editor/index.js";
import {
  MarkerSeverity,
  Position,
  Range,
  Selection,
  Uri,
} from "../src/editor/index.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
  EditorDOMStyleLike,
} from "../src/editor/index.js";
import {
  ContentWidgetPositionPreference,
  OverlayWidgetPositionPreference,
  type IContentWidget,
  type IOverlayWidget,
} from "../src/editor/index.js";
import { Panel } from "../src/panel.js";
import type { WidgetSkin } from "../src/widget.js";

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
  focusCount = 0;
  blurCount = 0;
  readonly cssVars = new Map<string, string>();

  constructor(tag: string, ownerDoc: FakeDOMDocument | null) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDoc;
    const styleObj: EditorDOMStyleLike = {
      setProperty: (name: string, value: string): void => {
        styleObj[name] = value;
        this.cssVars.set(name, value);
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

  focus = (): void => {
    this.focusCount += 1;
  };

  blur = (): void => {
    this.blurCount += 1;
  };
}

class FakeDOMDocument implements EditorDOMDocumentLike {
  createElement(tag: string): FakeDOMElement {
    return new FakeDOMElement(tag, this);
  }
}

function createFakeHost(
  width = 800,
  height = 500,
): { readonly doc: FakeDOMDocument; readonly host: FakeDOMElement } {
  const doc = new FakeDOMDocument();
  const host = doc.createElement("div");
  host.clientWidth = width;
  host.clientHeight = height;
  return { doc, host };
}

function createIsolatedServices(): Required<CodeEditorServices> & {
  readonly models: ModelRegistry;
  readonly themes: ThemeService;
  readonly languages: LanguageRegistry;
  readonly markers: MarkerService;
  readonly clipboard: MemoryClipboardAdapter;
} {
  return {
    models: new ModelRegistry(),
    themes: new ThemeService(),
    languages: new LanguageRegistry(),
    markers: new MarkerService(),
    clipboard: new MemoryClipboardAdapter(),
  };
}

function keyEvent(
  key: string,
  opts: {
    readonly code?: string;
    readonly ctrl?: boolean;
    readonly shift?: boolean;
    readonly alt?: boolean;
    readonly meta?: boolean;
  } = {},
): KeyEventLike {
  return {
    key,
    ...(opts.code !== undefined ? { code: opts.code } : {}),
    modifiers: {
      ctrl: opts.ctrl ?? false,
      shift: opts.shift ?? false,
      alt: opts.alt ?? false,
      meta: opts.meta ?? false,
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("CodeEditor & createEditor", () => {
  const disposables: Array<{ dispose(): void }> = [];

  function track<T extends { dispose(): void }>(item: T): T {
    disposables.push(item);
    return item;
  }

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()!.dispose();
    }
  });

  // -------------------------------------------------------------------------
  // 1. Creation, DOM mounting, UIWidget scene graph & focus
  // -------------------------------------------------------------------------

  describe("Construction, DOM host, UIWidget scene-graph integration & focus", () => {
    it("creates headless editors with monotonic IDs, default services, and all subsystem getters", () => {
      const editorA = track(createEditor(null, { value: "hello" }));
      const editorB = track(createEditor(null));

      expect(editorA).toBeInstanceOf(CodeEditor);
      expect(editorA.getId()).toMatch(/^editor-\d+$/);
      expect(editorB.getId()).toMatch(/^editor-\d+$/);
      expect(editorA.getId()).not.toBe(editorB.getId());
      expect(editorA.id).toBe(editorA.getId());
      expect(editorA.getValue()).toBe("hello");
      expect(editorB.getValue()).toBe("");
      expect(editorA.isDisposed()).toBe(false);

      // Verify all subsystem getters are exposed and initialized
      expect(editorA.cursor).not.toBeNull();
      expect(editorA.viewport).not.toBeNull();
      expect(editorA.minimap).toBeDefined();
      expect(editorA.keybindings).toBeDefined();
      expect(editorA.commands).toBeDefined();
      expect(editorA.actions).toBeDefined();
      expect(editorA.contextKeys).toBeDefined();
      expect(editorA.clipboard).toBeDefined();
      expect(editorA.ime).not.toBeNull();
      expect(editorA.tokenization).not.toBeNull();
      expect(editorA.semanticTokens).toBeDefined();
      expect(editorA.folding).not.toBeNull();
      expect(editorA.brackets).toBeDefined();
      expect(editorA.autoClosing).toBeDefined();
      expect(editorA.autoIndent).toBeDefined();
      expect(editorA.find).not.toBeNull();
      expect(editorA.snippets).toBeDefined();
      expect(editorA.contentWidgets).toBeDefined();
      expect(editorA.overlayWidgets).toBeDefined();
      expect(editorA.viewZones).toBeDefined();
      expect(editorA.suggest).not.toBeNull();
      expect(editorA.hover).not.toBeNull();
      expect(editorA.signatureHelp).not.toBeNull();
      expect(editorA.codeActions).not.toBeNull();
      expect(editorA.codeLens).not.toBeNull();
      expect(editorA.inlayHints).not.toBeNull();
      expect(editorA.peek).not.toBeNull();
      expect(editorA.rename).not.toBeNull();
      expect(editorA.commandPalette).toBeDefined();
      expect(editorA.accessibilityController).toBeDefined();
      expect(editorA.domRenderer).toBeNull();
    });

    it("mounts onto a duck-typed EditorDOMHost, applies themes, and forwards focus/blur", () => {
      const services = createIsolatedServices();
      const { host } = createFakeHost(900, 480);
      const editor = track(
        createEditor(
          host,
          {
            value: "const x = 1;",
            language: "typescript",
            theme: "vs-dark",
            ariaLabel: "Main editor",
          },
          services,
        ),
      );

      expect(editor.domRenderer).not.toBeNull();
      expect(editor.getLayoutInfo().width).toBe(900);
      expect(editor.getLayoutInfo().height).toBe(480);

      const rootEl = editor.domRenderer!.getRootElement() as FakeDOMElement;
      const inputEl = editor.domRenderer!.getInputElement() as FakeDOMElement;
      expect(rootEl.cssVars.get("--four-editor-bg")).toBe("#1E1E1E");
      expect(inputEl.getAttribute("aria-label")).toBe("Main editor");

      const skinCalls: string[] = [];
      editor.skin = {
        onAttach: () => skinCalls.push("attach"),
        onLayout: () => skinCalls.push("layout"),
        onStateChange: () => skinCalls.push("state"),
        onContentChange: () => skinCalls.push("content"),
        onDetach: () => skinCalls.push("detach"),
      };
      skinCalls.length = 0;

      // Theme switch re-applies CSS variables and notifies skin
      services.themes.setTheme("vs");
      expect(rootEl.cssVars.get("--four-editor-bg")).toBe("#FFFFFF");
      expect(skinCalls).toContain("content");

      // Focus/blur lifecycle
      const focusEvents: string[] = [];
      editor.onDidFocusEditorText(() => focusEvents.push("focusText"));
      editor.onDidFocusEditorWidget(() => focusEvents.push("focusWidget"));
      editor.onDidBlurEditorText(() => focusEvents.push("blurText"));
      editor.onDidBlurEditorWidget(() => focusEvents.push("blurWidget"));

      expect(editor.hasTextFocus()).toBe(false);
      expect(editor.hasWidgetFocus()).toBe(false);
      editor.focus();
      expect(editor.hasTextFocus()).toBe(true);
      expect(editor.hasWidgetFocus()).toBe(true);
      expect(editor.focused).toBe(true);
      expect(inputEl.focusCount).toBe(1);
      expect(editor.contextKeys.getContextValue("editorTextFocus")).toBe(true);
      expect(editor.contextKeys.getContextValue("editorFocus")).toBe(true);
      expect(focusEvents).toEqual(["focusText", "focusWidget"]);

      editor.blur();
      expect(editor.hasTextFocus()).toBe(false);
      expect(editor.hasWidgetFocus()).toBe(false);
      expect(inputEl.blurCount).toBe(1);
      expect(focusEvents).toEqual([
        "focusText",
        "focusWidget",
        "blurText",
        "blurWidget",
      ]);

      // Updating ariaLabel propagates to DOM input element
      editor.updateOptions({ ariaLabel: "Updated label" });
      expect(inputEl.getAttribute("aria-label")).toBe("Updated label");

      services.themes.dispose();
      services.markers.dispose();
      services.languages.dispose();
    });

    it("integrates into Panel layout, syncs viewport size, and routes @fourjs/input key events", () => {
      const services = createIsolatedServices();
      const panel = track(
        new Panel({
          width: 1000,
          height: 600,
          layout: { type: "flex", direction: "column", padding: 10 },
        }),
      );
      const editor = track(
        createEditor(null, { value: "abc", language: "plaintext" }, services),
      );
      panel.add(editor);
      panel.layout();

      // Default intrinsic size 640x400 when width/height not explicitly set
      expect(editor.measuredWidth).toBe(640);
      expect(editor.measuredHeight).toBe(400);
      expect(editor.getLayoutInfo().width).toBe(640);
      expect(editor.getLayoutInfo().height).toBe(400);

      // Explicit resize via UIWidget width/height + parent layout
      editor.width = 720;
      editor.height = 300;
      panel.layout();
      expect(editor.getLayoutInfo().width).toBe(720);
      expect(editor.getLayoutInfo().height).toBe(300);

      // WidgetSkin receives content change notifications on renderSnapshot & edits
      const onContentChange = vi.fn();
      const skin: WidgetSkin = { onContentChange };
      editor.skin = skin;
      editor.renderSnapshot();
      expect(onContentChange).toHaveBeenCalled();

      // Route @fourjs/input SceneKeyEvent through UIWidget listeners
      const keyUps: string[] = [];
      editor.onKeyUp((e) => keyUps.push(e.key));

      const downEvt = new SceneKeyEvent({
        type: "keydown",
        target: editor,
        key: "X",
        code: "KeyX",
      });
      dispatchKeyEvent(downEvt, [panel, editor]);
      expect(editor.getValue()).toBe("Xabc");
      expect(downEvt.defaultPrevented).toBe(true);

      const upEvt = new SceneKeyEvent({
        type: "keyup",
        target: editor,
        key: "X",
        code: "KeyX",
      });
      dispatchKeyEvent(upEvt, [panel, editor]);
      expect(keyUps).toEqual(["X"]);

      // Non-handled key does not preventDefault
      const metaEvt = new SceneKeyEvent({
        type: "keydown",
        target: editor,
        key: "Shift",
        code: "ShiftLeft",
      });
      dispatchKeyEvent(metaEvt, [panel, editor]);
      expect(metaEvt.defaultPrevented).toBe(false);

      // Disabled widget ignores scene keydown/keyup events
      editor.disabled = true;
      const disabledDown = new SceneKeyEvent({
        type: "keydown",
        target: editor,
        key: "Z",
        code: "KeyZ",
      });
      dispatchKeyEvent(disabledDown, [panel, editor]);
      expect(editor.getValue()).toBe("Xabc");
      dispatchKeyEvent(
        new SceneKeyEvent({
          type: "keyup",
          target: editor,
          key: "Z",
          code: "KeyZ",
        }),
        [panel, editor],
      );
      expect(keyUps).toEqual(["X"]);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Model Management, Detached Mode, Shared Models & Disposal Semantics
  // -------------------------------------------------------------------------

  describe("Model lifecycle, shared models, detached mode & disposal semantics", () => {
    it("supports getValue options, setValue, setModel swap, and detached null mode", () => {
      const services = createIsolatedServices();
      const uri = Uri.parse("file:///app/index.ts");
      const editor = track(
        createEditor(
          null,
          {
            value: "\uFEFFline1\nline2",
            language: "typescript",
            uri,
          },
          services,
        ),
      );

      expect(editor.getModel()?.uri.equals(uri)).toBe(true);
      expect(editor.getValue()).toBe("line1\nline2");
      expect(editor.getValue({ preserveBOM: true })).toBe("\uFEFFline1\nline2");
      expect(editor.getValue({ lineEnding: "\r\n" })).toBe("line1\r\nline2");
      expect(editor.getValue({ lineEnding: "\n" })).toBe("line1\nline2");

      editor.setValue("replaced");
      expect(editor.getValue()).toBe("replaced");

      const modelEvents: IModelChangedEvent[] = [];
      editor.onDidChangeModel((e) => modelEvents.push(e));

      // No-op setting same model
      editor.setModel(editor.getModel());
      expect(modelEvents).toHaveLength(0);

      // Detach to null
      editor.setModel(null);
      expect(modelEvents).toHaveLength(1);
      expect(modelEvents[0].oldModelUrl?.equals(uri)).toBe(true);
      expect(modelEvents[0].newModelUrl).toBeNull();
      expect(editor.getModel()).toBeNull();
      expect(editor.getValue()).toBe("");
      expect(editor.getPosition()).toBeNull();
      expect(editor.getSelection()).toBeNull();
      expect(editor.getSelections()).toBeNull();
      expect(editor.getVisibleRanges()).toEqual([]);
      expect(editor.getScrollTop()).toBe(0);
      expect(editor.getScrollLeft()).toBe(0);
      expect(editor.getScrollHeight()).toBe(0);
      expect(editor.getScrollWidth()).toBe(0);
      expect(editor.getLayoutInfo().width).toBe(640);
      expect(editor.renderSnapshot()).toBeNull();
      expect(editor.saveViewState()).toBeNull();
      expect(editor.deltaDecorations([], [])).toEqual([]);
      expect(editor.executeEdits("src", [])).toBe(false);
      expect(editor.pushUndoStop()).toBe(false);

      // Inert decorations collection while detached
      const emptyCol = editor.createDecorationsCollection();
      expect(emptyCol.length).toBe(0);
      expect(emptyCol.set([])).toEqual([]);
      expect(emptyCol.append([])).toEqual([]);
      emptyCol.clear();
      expect(emptyCol.getRange(0)).toBeNull();
      expect(emptyCol.getRanges()).toEqual([]);
      expect(
        emptyCol.has({
          id: "x",
          ownerId: 0,
          range: new Range(1, 1, 1, 1),
          options: {},
        }),
      ).toBe(false);

      // Safe no-ops while detached
      editor.setValue("ignored");
      editor.setPosition(new Position(1, 1));
      editor.setSelection(new Selection(1, 1, 1, 1));
      editor.setSelections([new Selection(1, 1, 1, 1)]);
      editor.revealLine(1);
      editor.revealLineInCenter(1);
      editor.revealLineInCenterIfOutsideViewport(1);
      editor.revealPosition(new Position(1, 1));
      editor.revealPositionInCenter(new Position(1, 1));
      editor.revealRange(new Range(1, 1, 1, 1));
      editor.revealRangeInCenter(new Range(1, 1, 1, 1));
      editor.setScrollTop(10);
      editor.setScrollLeft(10);
      editor.setScrollPosition({ scrollTop: 5, scrollLeft: 5 });
      editor.handleWheel(10, 10);
      editor.restoreViewState({
        cursorState: [],
        scrollTop: 0,
        scrollLeft: 0,
        collapsedFoldLines: [],
      });
      const detachedMouse = editor.handleMouseDown(10, 10);
      expect(detachedMouse.position).toBeNull();

      // Re-attach a new model
      const model2 = track(services.models.createModel("second", "javascript"));
      editor.setModel(model2);
      expect(editor.getValue()).toBe("second");
      expect(modelEvents).toHaveLength(2);
      expect(modelEvents[1].newModelUrl?.equals(model2.uri)).toBe(true);
    });

    it("releases implicit models and replaces mounted text immediately on model changes", () => {
      const services = createIsolatedServices();
      const { host } = createFakeHost();
      const editor = track(createEditor(host, { value: "previous" }, services));
      const original = editor.getModel()!;
      const text = (node: FakeDOMElement): string =>
        (node.textContent ?? "") + node.childList.map(text).join("");
      const root = editor.domRenderer!.getRootElement() as FakeDOMElement;
      expect(text(root)).toContain("previous");

      const external = track(services.models.createModel("replacement"));
      editor.setModel(external);
      expect(original.isDisposed()).toBe(true);
      expect(services.models.getModel(original.uri)).toBeNull();
      expect(text(root)).not.toContain("previous");
      expect(text(root)).toContain("replacement");

      editor.setModel(null);
      expect(text(root)).not.toContain("replacement");
      expect(external.isDisposed()).toBe(false);
      const reused = track(
        services.models.createModel("reopened", "plaintext", original.uri),
      );
      editor.setModel(reused);
      expect(text(root)).toContain("reopened");
      reused.dispose();
      expect(text(root)).not.toContain("reopened");
    });

    it("supports multiple editors sharing one TextModel and disposes owned vs shared models properly", () => {
      const services = createIsolatedServices();
      const shared = track(
        services.models.createModel("alpha\nbeta", "typescript"),
      );

      const edA = track(createEditor(null, { model: shared }, services));
      const edB = track(createEditor(null, { model: shared }, services));

      const bChanges: string[] = [];
      const bLangs: string[] = [];
      const bOpts: number[] = [];
      const bDecs: number[] = [];
      edB.onDidChangeModelContent((e) => bChanges.push(e.changes[0].text));
      edB.onDidChangeModelLanguage((e) => bLangs.push(e.newLanguage));
      edB.onDidChangeModelOptions(() => bOpts.push(1));
      edB.onDidChangeModelDecorations(() => bDecs.push(1));

      edA.setPosition(new Position(1, 6));
      edA.type("!");
      expect(edB.getValue()).toBe("alpha!\nbeta");
      expect(bChanges).toEqual(["!"]);
      // Independent cursor positions
      expect(edA.getPosition()).toEqual(new Position(1, 7));
      expect(edB.getPosition()).toEqual(new Position(1, 1));

      shared.setLanguage("python");
      expect(bLangs).toEqual(["python"]);
      expect(edB.contextKeys.getContextValue("editorLangId")).toBe("python");

      shared.updateOptions({ tabSize: 2 });
      expect(bOpts).toHaveLength(1);

      edA.deltaDecorations(
        [],
        [{ range: new Range(1, 1, 1, 4), options: { className: "hl" } }],
      );
      expect(bDecs).toHaveLength(1);

      // Disposing edA does NOT dispose shared model
      edA.dispose();
      expect(shared.isDisposed()).toBe(false);
      expect(edB.getModel()).toBe(shared);

      // Disposing shared model automatically detaches edB
      shared.dispose();
      expect(edB.getModel()).toBeNull();

      // Editor created with implicit owned model DOES dispose it on editor.dispose()
      const ownedEditor = createEditor(null, { value: "owned" }, services);
      const ownedModel = ownedEditor.getModel()!;
      expect(ownedModel.isDisposed()).toBe(false);
      ownedEditor.dispose();
      expect(ownedModel.isDisposed()).toBe(true);

      // Detached construction via `{ model: null }`
      const detached = track(createEditor(null, { model: null }, services));
      expect(detached.getModel()).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // 3. Typing, Auto-Closing, Electric Outdent, Auto-Indent, executeEdits, ReadOnly
  // -------------------------------------------------------------------------

  describe("Typing, auto-closing, electric outdent, auto-indent & read-only", () => {
    it("handles auto-closing brackets/quotes, overtype skip, auto-surround, paired backspace, and electric outdent", () => {
      const services = createIsolatedServices();
      const editor = track(
        createEditor(
          null,
          { value: "", language: "typescript", tabSize: 2, insertSpaces: true },
          services,
        ),
      );

      // Auto-close '(' -> '(|)'
      editor.type("(");
      expect(editor.getValue()).toBe("()");
      expect(editor.getPosition()).toEqual(new Position(1, 2));

      // Overtype ')' skips over closing paren
      editor.type(")");
      expect(editor.getValue()).toBe("()");
      expect(editor.getPosition()).toEqual(new Position(1, 3));

      // Paired backspace between '(' and ')'
      editor.setPosition(new Position(1, 2));
      editor.handleKeyDown(keyEvent("Backspace", { code: "Backspace" }));
      expect(editor.getValue()).toBe("");
      expect(editor.getPosition()).toEqual(new Position(1, 1));

      // Auto-surround on selection
      editor.setValue("foo");
      editor.setSelection(new Selection(1, 1, 1, 4));
      editor.type('"');
      expect(editor.getValue()).toBe('"foo"');

      // Multi-char type & empty type
      editor.setValue("");
      editor.type("");
      editor.type("function f() ");
      editor.type("{");
      expect(editor.getValue()).toBe("function f() {}");
      expect(editor.getPosition()).toEqual(new Position(1, 15));

      // Enter inside '{|}' splits with auto-indent
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      expect(editor.getValue()).toBe("function f() {\n  \n}");
      expect(editor.getPosition()).toEqual(new Position(2, 3));

      // Electric outdent when typing '}' on an indented line
      editor.setValue("function f() {\n  ");
      editor.setPosition(new Position(2, 3));
      editor.type("}");
      expect(editor.getValue()).toBe("function f() {\n}");
      expect(editor.getPosition()).toEqual(new Position(2, 2));

      // Multi-cursor Enter uses cursor.enter()
      editor.setValue("a\nb");
      editor.setSelections([
        new Selection(1, 2, 1, 2),
        new Selection(2, 2, 2, 2),
      ]);
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      expect(editor.getValue()).toBe("a\n\nb\n");
    });

    it("supports executeEdits, pushUndoStop, trigger, executeCommand, and enforces readOnly", () => {
      const services = createIsolatedServices();
      const editor = track(
        createEditor(null, { value: "hello", language: "plaintext" }, services),
      );

      // Array endCursorState
      const ok1 = editor.executeEdits(
        "test",
        [{ range: new Range(1, 6, 1, 6), text: " world" }],
        [new Selection(1, 12, 1, 12)],
      );
      expect(ok1).toBe(true);
      expect(editor.getValue()).toBe("hello world");
      expect(editor.getPosition()).toEqual(new Position(1, 12));

      expect(editor.pushUndoStop()).toBe(true);

      // Function CursorStateComputer
      const ok2 = editor.executeEdits(
        "test",
        [{ range: new Range(1, 1, 1, 6), text: "hi" }],
        () => [new Selection(1, 3, 1, 3)],
      );
      expect(ok2).toBe(true);
      expect(editor.getValue()).toBe("hi world");
      expect(editor.getPosition()).toEqual(new Position(1, 3));

      // No endCursorState
      expect(
        editor.executeEdits("test", [
          { range: new Range(1, 3, 1, 3), text: "!" },
        ]),
      ).toBe(true);
      expect(editor.getValue()).toBe("hi! world");

      // trigger("type") & trigger command & unknown command
      editor.setPosition(new Position(1, 10));
      editor.trigger("test", "type", { text: "?" });
      expect(editor.getValue()).toBe("hi! world?");
      editor.trigger("test", "undo");
      expect(editor.getValue()).toBe("hi! world");
      editor.trigger("test", "nonexistent.command");

      // Custom command with payload via trigger and executeCommand
      let receivedArg: unknown = null;
      const cmdId = editor.addCommand(0, (arg) => {
        receivedArg = arg;
        return 42;
      });
      expect(cmdId).not.toBeNull();
      editor.trigger("src", cmdId!, { k: 1 });
      expect(receivedArg).toEqual({ k: 1 });
      expect(editor.executeCommand("src", cmdId!, "hello")).toBe(42);
      expect(receivedArg).toBe("hello");

      // Read-only mode blocks edits
      editor.updateOptions({ readOnly: true });
      const before = editor.getValue();
      editor.type("blocked");
      expect(
        editor.executeEdits("test", [
          { range: new Range(1, 1, 1, 1), text: "x" },
        ]),
      ).toBe(false);
      editor.handleKeyDown(keyEvent("Backspace", { code: "Backspace" }));
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      expect(editor.getValue()).toBe(before);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Built-in Keybindings, Navigation, Clipboard, Multi-cursor, Find, Escape
  // -------------------------------------------------------------------------

  describe("Built-in keybindings, clipboard, line ops, find & escape priority", () => {
    it("handles full navigation, selection, delete, undo/redo, and surrogate emoji typing", () => {
      const services = createIsolatedServices();
      const lines = Array.from({ length: 30 }, (_, i) => `  word${i} tail${i}`);
      const editor = track(
        createEditor(
          null,
          { value: lines.join("\n"), language: "plaintext" },
          services,
        ),
      );
      editor.layout({ width: 640, height: 100 });

      const keyDownLog: string[] = [];
      editor.onKeyDown((e) => keyDownLog.push(e.key));

      // Arrows & Shift+Arrows
      editor.handleKeyDown(keyEvent("ArrowRight", { code: "ArrowRight" }));
      expect(editor.getPosition()).toEqual(new Position(1, 2));
      editor.handleKeyDown(
        keyEvent("ArrowRight", { code: "ArrowRight", shift: true }),
      );
      expect(editor.getSelection()?.isEmpty()).toBe(false);
      editor.handleKeyDown(keyEvent("ArrowLeft", { code: "ArrowLeft" }));
      editor.handleKeyDown(
        keyEvent("ArrowLeft", { code: "ArrowLeft", shift: true }),
      );
      editor.handleKeyDown(keyEvent("ArrowDown", { code: "ArrowDown" }));
      editor.handleKeyDown(
        keyEvent("ArrowDown", { code: "ArrowDown", shift: true }),
      );
      editor.handleKeyDown(keyEvent("ArrowUp", { code: "ArrowUp" }));
      editor.handleKeyDown(
        keyEvent("ArrowUp", { code: "ArrowUp", shift: true }),
      );

      // Word nav
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(
        keyEvent("ArrowRight", { code: "ArrowRight", ctrl: true }),
      );
      expect(editor.getPosition()!.column).toBeGreaterThan(1);
      editor.handleKeyDown(
        keyEvent("ArrowRight", { code: "ArrowRight", ctrl: true, shift: true }),
      );
      editor.handleKeyDown(
        keyEvent("ArrowLeft", { code: "ArrowLeft", ctrl: true }),
      );
      editor.handleKeyDown(
        keyEvent("ArrowLeft", { code: "ArrowLeft", ctrl: true, shift: true }),
      );

      // Home / End / Ctrl+Home / Ctrl+End / PageDown / PageUp / Ctrl+A
      editor.setPosition(new Position(2, 5));
      editor.handleKeyDown(keyEvent("Home", { code: "Home" }));
      editor.handleKeyDown(keyEvent("Home", { code: "Home", shift: true }));
      editor.handleKeyDown(keyEvent("End", { code: "End" }));
      editor.handleKeyDown(keyEvent("End", { code: "End", shift: true }));
      editor.handleKeyDown(keyEvent("End", { code: "End", ctrl: true }));
      expect(editor.getPosition()?.lineNumber).toBe(30);
      editor.handleKeyDown(
        keyEvent("Home", { code: "Home", ctrl: true, shift: true }),
      );
      editor.handleKeyDown(keyEvent("Home", { code: "Home", ctrl: true }));
      expect(editor.getPosition()).toEqual(new Position(1, 1));
      editor.handleKeyDown(
        keyEvent("End", { code: "End", ctrl: true, shift: true }),
      );
      editor.handleKeyDown(keyEvent("Home", { code: "Home", ctrl: true }));

      editor.handleKeyDown(keyEvent("PageDown", { code: "PageDown" }));
      expect(editor.getPosition()!.lineNumber).toBeGreaterThan(1);
      editor.handleKeyDown(
        keyEvent("PageDown", { code: "PageDown", shift: true }),
      );
      editor.handleKeyDown(keyEvent("PageUp", { code: "PageUp" }));
      editor.handleKeyDown(keyEvent("PageUp", { code: "PageUp", shift: true }));

      editor.handleKeyDown(keyEvent("a", { code: "KeyA", ctrl: true }));
      expect(editor.getSelection()?.startLineNumber).toBe(1);
      expect(editor.getSelection()?.endLineNumber).toBe(30);

      // Delete, Ctrl+Backspace, Ctrl+Delete, Tab, Shift+Tab, Undo, Redo
      editor.setValue("hello world");
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(keyEvent("Delete", { code: "Delete" }));
      expect(editor.getValue()).toBe("ello world");
      editor.setPosition(new Position(1, 5));
      editor.handleKeyDown(
        keyEvent("Backspace", { code: "Backspace", ctrl: true }),
      );
      expect(editor.getValue()).toBe(" world");
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(keyEvent("Delete", { code: "Delete", ctrl: true }));
      expect(editor.getValue()).toBe("");

      editor.handleKeyDown(keyEvent("z", { code: "KeyZ", ctrl: true }));
      expect(editor.getValue()).toBe(" world");
      editor.handleKeyDown(keyEvent("y", { code: "KeyY", ctrl: true }));
      expect(editor.getValue()).toBe("");
      editor.handleKeyDown(keyEvent("z", { code: "KeyZ", ctrl: true }));
      editor.handleKeyDown(
        keyEvent("z", { code: "KeyZ", ctrl: true, shift: true }),
      );
      expect(editor.getValue()).toBe("");

      // Tab / Shift+Tab
      editor.setValue("abc");
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab" }));
      expect(editor.getValue()).toBe("    abc");
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab", shift: true }));
      expect(editor.getValue()).toBe("abc");

      // Surrogate pair emoji key & non-printable control/empty key
      expect(editor.handleKeyDown(keyEvent("😀"))).toBe(true);
      expect(editor.getValue().startsWith("😀")).toBe(true);
      expect(editor.handleKeyDown(keyEvent(""))).toBe(false);
      expect(editor.handleKeyDown(keyEvent("\x07"))).toBe(false);
      expect(keyDownLog.length).toBeGreaterThan(10);
    });

    it.each(["Cut", "Paste"])(
      "cancels pending %s after model switches or read-only changes",
      async (operation) => {
        for (const switchModel of [false, true]) {
          const services = createIsolatedServices();
          const original = track(new TextModel("original"));
          const other = track(new TextModel("other"));
          const editor = track(
            createEditor(null, { model: original }, services),
          );
          await services.clipboard.writeText("pasted");
          editor.setSelection(new Selection(1, 2, 1, 5));
          const action = editor.getAction(
            `editor.action.clipboard${operation}Action`,
          )!;
          const pending = action.run();
          if (switchModel) {
            editor.setModel(other);
            editor.setPosition(new Position(1, 4));
          } else {
            editor.updateOptions({ readOnly: true });
          }
          await pending;
          expect(original.getValue()).toBe("original");
          expect(other.getValue()).toBe("other");
          expect(editor.getPosition()).toEqual(
            new Position(1, switchModel ? 4 : 5),
          );
        }
      },
    );

    it("handles clipboard copy/cut/paste, multi-cursor, line operations, comments, chords & find", async () => {
      const services = createIsolatedServices();
      const editor = track(
        createEditor(
          null,
          { value: "foo bar\nfoo baz\nqux", language: "typescript" },
          services,
        ),
      );

      // Copy & Paste via Ctrl+C / Ctrl+V
      editor.setSelection(new Selection(1, 1, 1, 4));
      editor.handleKeyDown(keyEvent("c", { code: "KeyC", ctrl: true }));
      await flushMicrotasks();
      expect(services.clipboard.readText()).toBe("foo");

      editor.setPosition(new Position(3, 4));
      editor.handleKeyDown(keyEvent("v", { code: "KeyV", ctrl: true }));
      await flushMicrotasks();
      expect(editor.getModel()?.getLineContent(3)).toBe("quxfoo");

      // Cut via Ctrl+X
      editor.setSelection(new Selection(3, 4, 3, 7));
      editor.handleKeyDown(keyEvent("x", { code: "KeyX", ctrl: true }));
      await flushMicrotasks();
      expect(editor.getModel()?.getLineContent(3)).toBe("qux");

      // Ctrl+D add next match & Ctrl+Shift+L select all occurrences
      editor.setSelection(new Selection(1, 1, 1, 4));
      editor.handleKeyDown(keyEvent("d", { code: "KeyD", ctrl: true }));
      expect(editor.getSelections()?.length).toBe(2);
      expect(
        editor.contextKeys.getContextValue("editorHasMultipleSelections"),
      ).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.getSelections()?.length).toBe(1);

      editor.setPosition(new Position(1, 2));
      editor.handleKeyDown(
        keyEvent("l", { code: "KeyL", ctrl: true, shift: true }),
      );
      expect(editor.getSelections()?.length).toBe(2);

      // Alt+Down / Alt+Up move lines, Shift+Alt+Down/Up duplicate, Ctrl+Shift+K delete lines
      editor.setValue("one\ntwo\nthree");
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(
        keyEvent("ArrowDown", { code: "ArrowDown", alt: true }),
      );
      expect(editor.getValue()).toBe("two\none\nthree");
      editor.handleKeyDown(keyEvent("ArrowUp", { code: "ArrowUp", alt: true }));
      expect(editor.getValue()).toBe("one\ntwo\nthree");
      editor.handleKeyDown(
        keyEvent("ArrowDown", { code: "ArrowDown", alt: true, shift: true }),
      );
      expect(editor.getValue()).toBe("one\none\ntwo\nthree");
      editor.handleKeyDown(
        keyEvent("ArrowUp", { code: "ArrowUp", alt: true, shift: true }),
      );
      expect(editor.getValue()).toBe("one\none\none\ntwo\nthree");
      editor.handleKeyDown(
        keyEvent("k", { code: "KeyK", ctrl: true, shift: true }),
      );
      expect(editor.getValue()).toBe("one\none\ntwo\nthree");

      // Ctrl+/ toggle line comment (TS '//' and plaintext fallback '//')
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(keyEvent("/", { code: "Slash", ctrl: true }));
      expect(editor.getModel()?.getLineContent(1)).toBe("// one");
      editor.handleKeyDown(keyEvent("/", { code: "Slash", ctrl: true }));
      expect(editor.getModel()?.getLineContent(1)).toBe("one");

      editor.getModel()?.setLanguage("plaintext");
      editor.handleKeyDown(keyEvent("/", { code: "Slash", ctrl: true }));
      expect(editor.getModel()?.getLineContent(1)).toBe("// one");

      // Find seeding modes: always (word), selection, never
      editor.setValue("alpha beta");
      editor.setPosition(new Position(1, 2));
      editor.handleKeyDown(keyEvent("f", { code: "KeyF", ctrl: true }));
      expect(editor.find?.getState().isRevealed).toBe(true);
      expect(editor.find?.getState().searchString).toBe("alpha");
      expect(editor.contextKeys.getContextValue("findWidgetVisible")).toBe(
        true,
      );

      editor.handleKeyDown(keyEvent("h", { code: "KeyH", ctrl: true }));
      expect(editor.find?.getState().isReplaceRevealed).toBe(true);

      editor.setSelection(new Selection(1, 7, 1, 11));
      editor.updateOptions({
        find: { seedSearchStringFromSelection: "selection" },
      });
      editor.handleKeyDown(keyEvent("f", { code: "KeyF", ctrl: true }));
      expect(editor.find?.getState().searchString).toBe("beta");

      editor.setPosition(new Position(1, 2));
      editor.handleKeyDown(keyEvent("f", { code: "KeyF", ctrl: true }));
      expect(editor.find?.getState().searchString).toBe("beta");

      editor.updateOptions({
        find: { seedSearchStringFromSelection: "never" },
      });
      editor.handleKeyDown(keyEvent("f", { code: "KeyF", ctrl: true }));
      expect(editor.find?.getState().isRevealed).toBe(true);

      // Chord keybinding resolution (pending + cancelled + matched)
      let chordFired = 0;
      const chordId = editor.addCommand(
        KeyMod.chord(
          KeyMod.CtrlCmd | KeyCode.KeyK,
          KeyMod.CtrlCmd | KeyCode.KeyC,
        ),
        () => {
          chordFired += 1;
        },
      );
      expect(chordId).not.toBeNull();
      expect(
        editor.handleKeyDown(keyEvent("k", { code: "KeyK", ctrl: true })),
      ).toBe(true);
      expect(
        editor.handleKeyDown(keyEvent("x", { code: "KeyX", ctrl: true })),
      ).toBe(true);
      expect(chordFired).toBe(0);
      editor.handleKeyDown(keyEvent("k", { code: "KeyK", ctrl: true }));
      editor.handleKeyDown(keyEvent("c", { code: "KeyC", ctrl: true }));
      expect(chordFired).toBe(1);
    });

    it("exercises Escape priority chain across commandPalette, rename, suggest, signatureHelp, hover, codeActions, peek, find, snippets, and selection", async () => {
      const services = createIsolatedServices();
      services.languages.registerCompletionItemProvider("typescript", {
        provideCompletionItems: () => ({
          suggestions: [
            {
              label: "console",
              kind: CompletionItemKind.Variable,
              insertText: "console",
              range: new Range(1, 1, 1, 1),
            },
          ],
        }),
      });
      services.languages.registerSignatureHelpProvider("typescript", {
        provideSignatureHelp: () => ({
          value: {
            signatures: [
              { label: "fn(a: number)", parameters: [{ label: "a" }] },
            ],
            activeSignature: 0,
            activeParameter: 0,
          },
        }),
      });
      services.languages.registerHoverProvider("typescript", {
        provideHover: () => ({ contents: [{ value: "Hover info" }] }),
      });
      services.languages.registerCodeActionProvider("typescript", {
        provideCodeActions: () => ({
          actions: [{ title: "Fix it", kind: CodeActionKind.QuickFix }],
        }),
      });
      services.languages.registerDefinitionProvider("typescript", {
        provideDefinition: (m) => [
          { uri: m.uri, range: new Range(1, 1, 1, 4) },
          { uri: m.uri, range: new Range(2, 1, 2, 4) },
        ],
      });

      const editor = track(
        createEditor(
          null,
          { value: "foo()\nbar()", language: "typescript" },
          services,
        ),
      );

      // Open all widgets and dismiss them one-by-one with Escape
      editor.handleKeyDown(keyEvent("F1", { code: "F1" }));
      expect(editor.commandPalette.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.commandPalette.getState().visible).toBe(false);

      await editor.rename!.startRename(new Position(1, 2));
      expect(editor.rename!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.rename!.getState().visible).toBe(false);

      await editor.suggest!.trigger(new Position(1, 1));
      expect(editor.suggest!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.suggest!.getState().visible).toBe(false);

      await editor.signatureHelp!.trigger(new Position(1, 5));
      expect(editor.signatureHelp!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.signatureHelp!.getState().visible).toBe(false);

      await editor.hover!.showAtPosition(new Position(1, 2));
      expect(editor.hover!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.hover!.getState().visible).toBe(false);

      await editor.codeActions!.refresh(new Range(1, 1, 1, 4));
      editor.codeActions!.openMenu();
      expect(editor.codeActions!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.codeActions!.getState().visible).toBe(false);

      await editor.peek!.peekDefinition(new Position(1, 2));
      expect(editor.peek!.getState().visible).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.peek!.getState().visible).toBe(false);

      editor.find!.open("foo");
      expect(editor.find!.getState().isRevealed).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.find!.getState().isRevealed).toBe(false);

      editor.snippets.insertSnippet(
        editor.getModel()!,
        new Selection(1, 1, 1, 1),
        "fn(${1:a}, ${2:b})$0",
      );
      expect(editor.snippets.isActive()).toBe(true);
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.snippets.isActive()).toBe(false);

      // Single non-empty selection collapses on Escape
      editor.setSelection(new Selection(1, 1, 1, 4));
      editor.handleKeyDown(keyEvent("Escape", { code: "Escape" }));
      expect(editor.getSelection()?.isEmpty()).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Options, Layout, Scrolling, Reveal & ViewState
  // -------------------------------------------------------------------------

  describe("Configuration, layout, scrolling, reveal & viewState", () => {
    it("updates options, diffs changedKeys, and restores view state (cursors, scroll, folds)", () => {
      const services = createIsolatedServices();
      const docLines = [
        "function outer() {",
        "  const a = 1;",
        "  const b = 2;",
        "}",
        ...Array.from(
          { length: 60 },
          (_, i) => `const line_${i} = "${"x".repeat(80)}";`,
        ),
      ];
      const editor = track(
        createEditor(
          null,
          { value: docLines.join("\n"), language: "typescript" },
          services,
        ),
      );

      const configEvents: IConfigurationChangedEvent[] = [];
      editor.onDidChangeConfiguration((e) => configEvents.push(e));

      editor.updateOptions({ tabSize: 2, fontSize: 16 });
      expect(configEvents).toHaveLength(1);
      expect(configEvents[0].changedKeys).toContain("tabSize");
      expect(configEvents[0].changedKeys).toContain("fontInfo");
      expect(editor.getOption("tabSize")).toBe(2);
      expect(editor.getOptions().fontInfo.fontSize).toBe(16);
      expect(editor.getRawOptions().tabSize).toBe(2);

      // Identical option update emits nothing
      editor.updateOptions({ tabSize: 2 });
      expect(configEvents).toHaveLength(1);

      // Layout & onDidLayoutChange
      const layouts: number[] = [];
      editor.onDidLayoutChange((info) => layouts.push(info.width));
      editor.layout({ width: 500, height: 180 });
      expect(layouts).toContain(500);
      expect(editor.getVisibleRanges().length).toBeGreaterThan(0);

      // Scroll & reveal methods
      const scrollEvents: number[] = [];
      editor.onDidScrollChange((e) => scrollEvents.push(e.scrollTop));

      editor.setScrollTop(200);
      expect(editor.getScrollTop()).toBe(200);
      editor.setScrollLeft(50);
      expect(editor.getScrollLeft()).toBe(50);
      expect(editor.getScrollHeight()).toBeGreaterThan(180);
      expect(editor.getScrollWidth()).toBeGreaterThan(0);
      expect(scrollEvents.length).toBeGreaterThan(0);

      editor.revealLine(50);
      expect(editor.getScrollTop()).toBeGreaterThan(200);
      editor.revealLineInCenter(10);
      editor.revealLineInCenterIfOutsideViewport(55);
      editor.revealPosition(new Position(30, 50));
      editor.revealPositionInCenter(new Position(25, 10));
      editor.revealRange(new Range(40, 1, 42, 10));
      editor.revealRangeInCenter(new Range(15, 1, 16, 10));

      // Fold region 1..3, set scroll and cursor, then saveViewState
      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(
        keyEvent("[", { code: "BracketLeft", ctrl: true, shift: true }),
      );
      expect(editor.folding?.getFoldState(1)).toBe("collapsed");
      expect(editor.folding?.isLineHidden(2)).toBe(true);

      editor.setSelections([
        new Selection(12, 3, 12, 8),
        new Selection(20, 1, 20, 5),
      ]);
      editor.setScrollPosition({ scrollTop: 120, scrollLeft: 30 });

      const saved: ICodeEditorViewState | null = editor.saveViewState();
      expect(saved).not.toBeNull();
      expect(saved!.collapsedFoldLines).toEqual([1]);
      expect(saved!.scrollTop).toBe(120);
      expect(saved!.scrollLeft).toBe(30);
      expect(saved!.cursorState).toHaveLength(2);

      // Mutate state completely
      editor.handleKeyDown(
        keyEvent("]", { code: "BracketRight", ctrl: true, shift: true }),
      );
      editor.folding?.unfoldAll();
      editor.setPosition(new Position(1, 1));
      editor.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
      expect(editor.folding?.getFoldState(1)).toBe("expanded");

      // Restore view state
      editor.restoreViewState(saved);
      expect(editor.folding?.getFoldState(1)).toBe("collapsed");
      expect(editor.getScrollTop()).toBe(120);
      expect(editor.getScrollLeft()).toBe(30);
      expect(editor.getSelections()).toHaveLength(2);
      expect(editor.getSelection()).toEqual(new Selection(12, 3, 12, 8));

      // Revealing a folded line automatically unfolds it
      editor.revealLine(2);
      expect(editor.folding?.isLineHidden(2)).toBe(false);

      // Null restore is safe no-op
      editor.restoreViewState(null);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Actions, Context Keys, Decorations, Content/Overlay Widgets, ViewZones
  // -------------------------------------------------------------------------

  describe("Actions, context keys, decorations, widgets & view zones", () => {
    it("registers actions with preconditions, decorations collections, widgets & view zones", () => {
      const services = createIsolatedServices();
      const editor = track(
        createEditor(null, { value: "line1\nline2\nline3" }, services),
      );

      const customFlag = editor.createContextKey<boolean>(
        "myCustomFlag",
        false,
      );
      let actionRan = 0;
      const actionDisp = editor.addAction({
        id: "custom.action",
        label: "Custom Action",
        precondition: "myCustomFlag",
        keybindings: [KeyMod.CtrlCmd | KeyCode.KeyM],
        run: () => {
          actionRan += 1;
        },
      });

      expect(editor.getAction("custom.action")).not.toBeNull();
      expect(
        editor.getSupportedActions().some((a) => a.id === "custom.action"),
      ).toBe(false);

      customFlag.set(true);
      expect(
        editor.getSupportedActions().some((a) => a.id === "custom.action"),
      ).toBe(true);
      editor.handleKeyDown(keyEvent("m", { code: "KeyM", ctrl: true }));
      expect(actionRan).toBe(1);
      actionDisp.dispose();
      expect(editor.getAction("custom.action")).toBeNull();

      // Decorations & collection
      const ids = editor.deltaDecorations(
        [],
        [{ range: new Range(1, 1, 1, 6), options: { className: "dec-a" } }],
      );
      expect(ids).toHaveLength(1);
      const col = editor.createDecorationsCollection([
        { range: new Range(2, 1, 2, 6), options: { className: "dec-b" } },
      ]);
      expect(col.length).toBe(1);
      col.clear();
      expect(col.length).toBe(0);

      // Content & Overlay Widgets
      const cw: IContentWidget = {
        getId: () => "cw-1",
        getDomNode: () => ({}),
        getPosition: () => ({
          position: new Position(1, 1),
          preference: [ContentWidgetPositionPreference.BELOW],
        }),
      };
      editor.addContentWidget(cw);
      expect(editor.contentWidgets.getContentWidget("cw-1")).toBe(cw);
      editor.layoutContentWidget(cw);
      editor.removeContentWidget(cw);
      expect(editor.contentWidgets.getContentWidget("cw-1")).toBeNull();

      const ow: IOverlayWidget = {
        getId: () => "ow-1",
        getDomNode: () => ({}),
        getPosition: () => ({
          preference: OverlayWidgetPositionPreference.TOP_RIGHT_CORNER,
        }),
      };
      editor.addOverlayWidget(ow);
      expect(editor.overlayWidgets.getOverlayWidget("ow-1")).toBe(ow);
      editor.layoutOverlayWidget(ow);
      editor.removeOverlayWidget(ow);
      expect(editor.overlayWidgets.getOverlayWidget("ow-1")).toBeNull();

      // ViewZones wired to viewport height
      const heightBefore = editor.getScrollHeight();
      let zoneId = "";
      editor.changeViewZones((acc) => {
        zoneId = acc.addZone({ afterLineNumber: 1, heightInPx: 120 });
      });
      expect(editor.getScrollHeight()).toBe(heightBefore + 120);

      editor.changeViewZones((acc) => {
        acc.removeZone(zoneId);
      });
      expect(editor.getScrollHeight()).toBe(heightBefore);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Tokenization, Semantic Tokens, Bracket Colorization, Markers, Folding in renderSnapshot()
  // -------------------------------------------------------------------------

  describe("renderSnapshot wiring (syntax + semantic + brackets + markers + folding + DOM)", () => {
    it("combines syntax, semantic tokens, bracket colorization, markers, and folding into renderSnapshot()", () => {
      const services = createIsolatedServices();
      const { host } = createFakeHost(700, 300);
      const code = [
        "function demo(a: number) {",
        '  // comment with ( and "str"',
        '  const s = "{not a bracket}";',
        "  return (a + 1));",
        "",
        "}",
      ].join("\n");

      const editor = track(
        createEditor(
          host,
          {
            value: code,
            language: "typescript",
            theme: "vs-dark",
            folding: true,
            showFoldingControls: "always",
            bracketPairColorization: { enabled: true },
            semanticHighlighting: true,
          },
          services,
        ),
      );

      // Add semantic token on line 1 for `demo` (line 0, col 9, len 4, type 0 = function)
      editor.semanticTokens.setLegend({
        tokenTypes: ["function", "parameter"],
        tokenModifiers: ["declaration"],
      });
      editor.semanticTokens.applyFullTokens({
        data: new Uint32Array([0, 9, 4, 0, 1]),
      });

      // Add a diagnostic marker on line 4
      services.markers.setModelMarkers(editor.getModel()!, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Unexpected closing parenthesis",
          startLineNumber: 4,
          startColumn: 17,
          endLineNumber: 4,
          endColumn: 18,
        },
      ]);

      const snap = editor.renderSnapshot();
      expect(snap).not.toBeNull();
      expect(snap!.lines.length).toBe(6);

      // Line 1 has semantic token class "function.declaration", bracket highlight, and expanded fold state
      const line1 = snap!.lines[0];
      expect(line1.gutter.foldState).toBe("expanded");
      expect(
        line1.spans.some((s) => s.classNames.includes("function.declaration")),
      ).toBe(true);
      expect(
        line1.spans.some((s) =>
          s.classNames.some((c) => c.startsWith("bracket-highlighting-")),
        ),
      ).toBe(true);

      // Line 4 has an unexpected closing ')' bracket colorized as unexpected AND error squiggle
      const line4 = snap!.lines[3];
      expect(
        line4.spans.some((s) =>
          s.classNames.includes("bracket-highlighting-unexpected"),
        ),
      ).toBe(true);
      expect(
        line4.spans.some((s) =>
          s.classNames.includes("four-editor-squiggle-error"),
        ),
      ).toBe(true);
      expect(snap!.overviewMarkers.length).toBeGreaterThan(0);
      expect(editor.domRenderer!.getPooledLineCount()).toBe(6);

      // Collapse line 1 and verify hidden lines (2..4) are removed from snapshot
      editor.folding!.fold(1);
      const collapsedSnap = editor.renderSnapshot();
      expect(collapsedSnap!.lines.length).toBe(3);
      expect(collapsedSnap!.lines[0].gutter.foldState).toBe("collapsed");

      // Test with semanticHighlighting disabled and bracketPairColorization disabled
      editor.folding!.unfoldAll();
      editor.updateOptions({
        semanticHighlighting: false,
        bracketPairColorization: { enabled: false },
      });
      const plainSnap = editor.renderSnapshot();
      expect(
        plainSnap!.lines[0].spans.some((s) =>
          s.classNames.includes("function.declaration"),
        ),
      ).toBe(false);
      expect(
        plainSnap!.lines[0].spans.some((s) =>
          s.classNames.some((c) => c.startsWith("bracket-highlighting-")),
        ),
      ).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Pointer Clicks, Dragging & Wheel
  // -------------------------------------------------------------------------

  describe("Pointer clicks, dragging & wheel scrolling", () => {
    it("handles single, shift, alt/ctrl multi-cursor, double, triple clicks, drag, and wheel", () => {
      const services = createIsolatedServices();
      const lines = [
        "hello world example",
        "second line here",
        ...Array.from({ length: 40 }, (_, i) => `row ${i}`),
      ];
      const editor = track(
        createEditor(null, { value: lines.join("\n") }, services),
      );
      editor.layout({ width: 640, height: 200 });

      const info = editor.getLayoutInfo();
      const lineHeight = editor.getOption("fontInfo").lineHeight;
      const charWidth =
        editor.getOption("fontInfo").typicalHalfwidthCharacterWidth;

      const mouseEvents: string[] = [];
      editor.onMouseDown(() => mouseEvents.push("down"));
      editor.onMouseMove(() => mouseEvents.push("move"));
      editor.onMouseUp(() => mouseEvents.push("up"));

      // Single click on line 1, col ~3
      const click1: IEditorMouseEvent = editor.handleMouseDown(
        info.contentLeft + charWidth * 2,
        2,
      );
      expect(click1.position?.lineNumber).toBe(1);
      expect(editor.getPosition()).toEqual(click1.position);
      expect(editor.hasTextFocus()).toBe(true);

      // Drag selection via mouseMove + mouseUp
      editor.handleMouseMove(info.contentLeft + charWidth * 5, 2);
      expect(editor.getSelection()?.isEmpty()).toBe(false);
      editor.handleMouseUp(info.contentLeft + charWidth * 5, 2);

      // MouseMove after mouseUp does not change selection
      const selAfterUp = editor.getSelection()!;
      editor.handleMouseMove(info.contentLeft + charWidth * 10, 2);
      expect(editor.getSelection()?.equalsRange(selAfterUp)).toBe(true);

      // Shift+click extends selection from anchor
      editor.setPosition(new Position(1, 1));
      editor.handleMouseDown(info.contentLeft + charWidth * 5, 2, {
        shiftKey: true,
      });
      expect(editor.getSelection()?.startColumn).toBe(1);
      expect(editor.getSelection()!.endColumn).toBeGreaterThan(1);
      editor.handleMouseUp(0, 0);

      // Alt+click adds a second cursor (multiCursorModifier: "alt")
      editor.setPosition(new Position(1, 1));
      editor.handleMouseDown(info.contentLeft + charWidth * 2, lineHeight + 2, {
        altKey: true,
      });
      expect(editor.getSelections()?.length).toBe(2);
      editor.handleMouseUp(0, 0);

      // Ctrl/Meta+click adds cursor when multiCursorModifier: "ctrlCmd"
      editor.updateOptions({ multiCursorModifier: "ctrlCmd" });
      editor.setPosition(new Position(1, 1));
      editor.handleMouseDown(info.contentLeft + charWidth * 2, lineHeight + 2, {
        metaKey: true,
      });
      expect(editor.getSelections()?.length).toBe(2);
      editor.handleMouseUp(0, 0);

      // Double-click selects word ("hello")
      editor.handleMouseDown(info.contentLeft + charWidth * 2, 2, {
        detail: 2,
      });
      expect(editor.getModel()?.getValueInRange(editor.getSelection()!)).toBe(
        "hello",
      );
      editor.handleMouseUp(0, 0);

      // Triple-click selects whole line
      editor.handleMouseDown(info.contentLeft + charWidth * 2, 2, {
        detail: 3,
      });
      expect(editor.getSelection()?.startLineNumber).toBe(1);
      expect(editor.getSelection()?.startColumn).toBe(1);
      expect(editor.getSelection()?.endLineNumber).toBe(2);
      editor.handleMouseUp(0, 0);

      // Right-click (button 2) emits event without altering selection
      const selBeforeRight = editor.getSelection()!;
      const rightEvt = editor.handleMouseDown(info.contentLeft, 2, {
        button: 2,
      });
      expect(rightEvt.button).toBe(2);
      expect(editor.getSelection()?.equalsRange(selBeforeRight)).toBe(true);

      // Wheel scrolling
      editor.handleWheel(0, 80);
      expect(editor.getScrollTop()).toBe(80);
      expect(mouseEvents).toContain("down");
      expect(mouseEvents).toContain("move");
      expect(mouseEvents).toContain("up");
    });
  });

  // -------------------------------------------------------------------------
  // 9. Language Providers End-to-End (Completion + Snippets, Hover, Rename, Definition, Markers)
  // -------------------------------------------------------------------------

  describe("Language providers integration (suggest/snippets, hover, rename, definition, markers, palette)", () => {
    it("supports completion with snippet Tab/Shift+Tab navigation, suggest arrow nav, and command palette Enter", async () => {
      const services = createIsolatedServices();
      services.languages.registerCompletionItemProvider("typescript", {
        provideCompletionItems: () => ({
          suggestions: [
            {
              label: "logSnippet",
              kind: CompletionItemKind.Snippet,
              insertText: "console.log(${1:msg}, ${2:val})$0",
              insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
              range: new Range(1, 1, 1, 1),
            },
            {
              label: "logPlain",
              kind: CompletionItemKind.Function,
              insertText: "console.log()",
              range: new Range(1, 1, 1, 1),
            },
          ],
        }),
      });

      const editor = track(
        createEditor(null, { value: "", language: "typescript" }, services),
      );

      // Trigger suggest via Ctrl+Space
      editor.handleKeyDown(keyEvent(" ", { code: "Space", ctrl: true }));
      await flushMicrotasks();
      expect(editor.suggest!.getState().visible).toBe(true);
      expect(editor.suggest!.getState().items.length).toBe(2);

      // Navigate suggest list with Down / Up
      const firstIndex = editor.suggest!.getState().selectedIndex;
      editor.handleKeyDown(keyEvent("ArrowDown", { code: "ArrowDown" }));
      expect(editor.suggest!.getState().selectedIndex).not.toBe(firstIndex);
      editor.handleKeyDown(keyEvent("ArrowUp", { code: "ArrowUp" }));
      expect(editor.suggest!.getState().selectedIndex).toBe(firstIndex);

      // Select logSnippet and accept via Tab
      const snippetIdx = editor
        .suggest!.getState()
        .items.findIndex((i) => i.label === "logSnippet");
      editor.suggest!.selectIndex(snippetIdx);
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab" }));
      await flushMicrotasks();

      expect(editor.getValue()).toBe("console.log(msg, val)");
      expect(editor.snippets.isActive()).toBe(true);
      expect(editor.contextKeys.getContextValue("inSnippetMode")).toBe(true);
      expect(editor.getModel()!.getValueInRange(editor.getSelection()!)).toBe(
        "msg",
      );

      // Tab advances to tabstop 2 ("val")
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab" }));
      await flushMicrotasks();
      expect(editor.getModel()!.getValueInRange(editor.getSelection()!)).toBe(
        "val",
      );

      // Shift+Tab rewinds to tabstop 1 ("msg")
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab", shift: true }));
      expect(editor.getModel()!.getValueInRange(editor.getSelection()!)).toBe(
        "msg",
      );

      // Two Tabs advance to $2 then $0 (finishing snippet session)
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab" }));
      await flushMicrotasks();
      editor.handleKeyDown(keyEvent("Tab", { code: "Tab" }));
      await flushMicrotasks();
      expect(editor.snippets.isActive()).toBe(false);
      expect(editor.contextKeys.getContextValue("inSnippetMode")).toBe(false);

      // Accept plain suggestion on Enter
      editor.setValue("");
      editor.setPosition(new Position(1, 1));
      await editor.suggest!.trigger(new Position(1, 1));
      const plainIdx = editor
        .suggest!.getState()
        .items.findIndex((i) => i.label === "logPlain");
      editor.suggest!.selectIndex(plainIdx);
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      await flushMicrotasks();
      expect(editor.getValue()).toBe("console.log()");

      // Command palette open via Ctrl+Shift+P and accept via Enter
      let paletteRan = false;
      editor.addAction({
        id: "z.palette.test",
        label: "Zeta Palette Test",
        run: () => {
          paletteRan = true;
        },
      });
      editor.handleKeyDown(
        keyEvent("p", { code: "KeyP", ctrl: true, shift: true }),
      );
      expect(editor.commandPalette.getState().visible).toBe(true);
      editor.commandPalette.setQuery("Zeta Palette");
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      await flushMicrotasks();
      expect(paletteRan).toBe(true);
      expect(editor.commandPalette.getState().visible).toBe(false);
    });

    it("supports hover, F2 rename commit, F12 definition jump, and F8/Shift+F8 marker navigation", async () => {
      const services = createIsolatedServices();
      services.languages.registerHoverProvider("typescript", {
        provideHover: () => ({
          contents: [{ value: "const count: number" }],
        }),
      });
      services.languages.registerRenameProvider("typescript", {
        resolveRenameLocation: () => ({
          range: new Range(1, 7, 1, 12),
          text: "count",
        }),
        provideRenameEdits: (m, _pos, newName) => ({
          edits: [
            {
              resource: m.uri,
              textEdit: { range: new Range(1, 7, 1, 12), text: newName },
            },
            {
              resource: m.uri,
              textEdit: { range: new Range(3, 8, 3, 13), text: newName },
            },
          ],
        }),
      });
      services.languages.registerDefinitionProvider("typescript", {
        provideDefinition: (m) => ({
          uri: m.uri,
          range: new Range(1, 7, 1, 12),
        }),
      });

      const editor = track(
        createEditor(
          null,
          {
            value: "const count = 1;\n// mid\nreturn count;",
            language: "typescript",
          },
          services,
        ),
      );

      // Hover
      const hoverState = await editor.hover!.showAtPosition(new Position(1, 8));
      expect(hoverState.visible).toBe(true);
      expect(hoverState.contents[0].value).toBe("const count: number");

      // F12 definition jumps cursor from line 3 to line 1 col 7
      editor.setPosition(new Position(3, 10));
      editor.handleKeyDown(keyEvent("F12", { code: "F12" }));
      await flushMicrotasks();
      expect(editor.getPosition()).toEqual(new Position(1, 7));

      // F2 rename + setInputValue + Enter commits edits across occurrences
      editor.handleKeyDown(keyEvent("F2", { code: "F2" }));
      await flushMicrotasks();
      expect(editor.rename!.getState().visible).toBe(true);
      expect(editor.contextKeys.getContextValue("renameInputVisible")).toBe(
        true,
      );
      editor.rename!.setInputValue("total");
      editor.handleKeyDown(keyEvent("Enter", { code: "Enter" }));
      await flushMicrotasks();
      expect(editor.getValue()).toBe("const total = 1;\n// mid\nreturn total;");

      // Markers F8 / Shift+F8 navigation
      services.markers.setModelMarkers(editor.getModel()!, "lint", [
        {
          severity: MarkerSeverity.Warning,
          message: "Warn line 1",
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 12,
        },
        {
          severity: MarkerSeverity.Error,
          message: "Error line 3",
          startLineNumber: 3,
          startColumn: 8,
          endLineNumber: 3,
          endColumn: 13,
        },
      ]);

      editor.setPosition(new Position(1, 1));
      editor.handleKeyDown(keyEvent("F8", { code: "F8" }));
      expect(editor.getPosition()).toEqual(new Position(1, 7));
      editor.handleKeyDown(keyEvent("F8", { code: "F8" }));
      expect(editor.getPosition()).toEqual(new Position(3, 8));
      editor.handleKeyDown(keyEvent("F8", { code: "F8", shift: true }));
      expect(editor.getPosition()).toEqual(new Position(1, 7));
    });
  });

  // -------------------------------------------------------------------------
  // 10. Idempotent Disposal & Post-Dispose Guards
  // -------------------------------------------------------------------------

  describe("Idempotent dispose() and post-dispose guards", () => {
    it("emits onDidDispose once, cleans up DOM host, and guards all post-dispose calls", () => {
      const services = createIsolatedServices();
      const { host } = createFakeHost(640, 400);
      const editor = createEditor(host, { value: "hello" }, services);

      let disposeCount = 0;
      editor.onDidDispose(() => {
        disposeCount += 1;
        editor.dispose();
      });

      editor.dispose();
      editor.dispose(); // idempotent

      expect(disposeCount).toBe(1);
      expect(editor.isDisposed()).toBe(true);
      expect(editor.getModel()).toBeNull();
      expect(host.childList).toHaveLength(0);

      // Post-dispose guards
      expect(editor.getValue()).toBe("");
      editor.setValue("x");
      editor.setModel(new TextModel("y"));
      editor.setPosition(new Position(1, 1));
      editor.setSelection(new Selection(1, 1, 1, 1));
      editor.setSelections([new Selection(1, 1, 1, 1)]);
      expect(editor.executeEdits("src", [])).toBe(false);
      expect(editor.pushUndoStop()).toBe(false);
      editor.trigger("src", "undo");
      expect(editor.executeCommand("src", "undo")).toBeUndefined();
      const noopDisp = editor.addAction({
        id: "post.dispose",
        label: "Noop",
        run: () => {},
      });
      noopDisp.dispose();
      expect(editor.addCommand(KeyCode.F1, () => {})).toBeNull();
      editor.updateOptions({ tabSize: 8 });
      editor.layout({ width: 100, height: 100 });
      editor.focus();
      editor.blur();
      expect(editor.hasTextFocus()).toBe(false);
      expect(editor.hasWidgetFocus()).toBe(false);
      expect(editor.deltaDecorations([], [])).toEqual([]);
      expect(editor.createDecorationsCollection().length).toBe(0);
      expect(editor.getVisibleRanges()).toEqual([]);
      editor.revealLine(1);
      editor.revealLineInCenter(1);
      editor.revealLineInCenterIfOutsideViewport(1);
      editor.revealPosition(new Position(1, 1));
      editor.revealPositionInCenter(new Position(1, 1));
      editor.revealRange(new Range(1, 1, 1, 1));
      editor.revealRangeInCenter(new Range(1, 1, 1, 1));
      editor.setScrollTop(10);
      editor.setScrollLeft(10);
      editor.setScrollPosition({ scrollTop: 1, scrollLeft: 1 });
      expect(editor.saveViewState()).toBeNull();
      editor.restoreViewState(null);
      editor.addContentWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.layoutContentWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.removeContentWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.addOverlayWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.layoutOverlayWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.removeOverlayWidget({
        getId: () => "x",
        getDomNode: () => null,
        getPosition: () => null,
      });
      editor.changeViewZones(() => {});
      expect(editor.handleKeyDown(keyEvent("a"))).toBe(false);
      editor.handleKeyUp(keyEvent("a"));
      expect(editor.handleMouseDown(0, 0).position).toBeNull();
      expect(editor.handleMouseMove(0, 0).position).toBeNull();
      expect(editor.handleMouseUp(0, 0).position).toBeNull();
      editor.handleWheel(0, 10);
      editor.type("abc");
      expect(editor.renderSnapshot()).toBeNull();
    });

    it("covers detached command execution, custom theme backgrounds, zero layout, and edge key/provider paths", async () => {
      const services = createIsolatedServices();
      // Custom theme with background token rule and no editorError.foreground color
      services.themes.defineTheme("custom-bg", {
        base: "vs",
        inherit: false,
        colors: {
          "editor.background": "#ffffff",
          "editor.foreground": "#000000",
        },
        rules: [
          {
            token: "keyword",
            foreground: "0000FF",
            background: "FFFF00",
            fontStyle: "bold",
          },
        ],
      });

      const editor = track(
        createEditor(
          null,
          {
            value: "const x = 1; )\n   ",
            language: "typescript",
            theme: "custom-bg",
          },
          services,
        ),
      );

      // Render snapshot with custom background token rule and missing editorError.foreground fallback
      const snap = editor.renderSnapshot();
      expect(snap).not.toBeNull();
      expect(snap!.lines[0].spans.some((s) => s.background === "#FFFF00")).toBe(
        true,
      );
      expect(snap!.lines[0].spans.some((s) => s.foreground === "#f14c4c")).toBe(
        true,
      );

      // executeEdits with null source
      expect(
        editor.executeEdits(
          null,
          [{ range: new Range(2, 1, 2, 1), text: " " }],
          [new Selection(2, 2, 2, 2)],
        ),
      ).toBe(true);

      // Find seed when cursor is on whitespace (word === null) in "always" mode
      editor.setPosition(new Position(2, 2));
      editor.handleKeyDown(keyEvent("f", { code: "KeyF", ctrl: true }));
      expect(editor.find?.getState().isRevealed).toBe(true);

      // F8 / Shift+F8 with zero markers, F12 with zero definitions
      editor.handleKeyDown(keyEvent("F8", { code: "F8" }));
      editor.handleKeyDown(keyEvent("F8", { code: "F8", shift: true }));
      editor.handleKeyDown(keyEvent("F12", { code: "F12" }));
      await flushMicrotasks();

      // Unbound ctrl/alt key & 2-char non-surrogate key & keybinding to missing command
      expect(
        editor.handleKeyDown(keyEvent("j", { code: "KeyJ", ctrl: true })),
      ).toBe(false);
      expect(editor.handleKeyDown(keyEvent("ab"))).toBe(false);
      editor.keybindings.addKeybindingRule({
        keybinding: KeyMod.CtrlCmd | KeyCode.KeyQ,
        command: "missing.command.id",
      });
      expect(
        editor.handleKeyDown(keyEvent("q", { code: "KeyQ", ctrl: true })),
      ).toBe(true);

      // Layout with 0x0 skips viewport resize sync safely
      editor.layout({ width: 0, height: 0 });
      expect(editor.measuredWidth).toBe(0);

      // Normal backspace (not paired)
      editor.setValue("ab");
      editor.setPosition(new Position(1, 3));
      editor.handleKeyDown(keyEvent("Backspace", { code: "Backspace" }));
      expect(editor.getValue()).toBe("a");

      // Run commands while detached (model === null) to verify all null guards
      editor.setModel(null);
      const detachedKeys: KeyEventLike[] = [
        keyEvent("ArrowLeft", { code: "ArrowLeft" }),
        keyEvent("ArrowLeft", { code: "ArrowLeft", shift: true }),
        keyEvent("ArrowRight", { code: "ArrowRight" }),
        keyEvent("ArrowRight", { code: "ArrowRight", shift: true }),
        keyEvent("ArrowUp", { code: "ArrowUp" }),
        keyEvent("ArrowUp", { code: "ArrowUp", shift: true }),
        keyEvent("ArrowDown", { code: "ArrowDown" }),
        keyEvent("ArrowDown", { code: "ArrowDown", shift: true }),
        keyEvent("ArrowLeft", { code: "ArrowLeft", ctrl: true }),
        keyEvent("ArrowLeft", { code: "ArrowLeft", ctrl: true, shift: true }),
        keyEvent("ArrowRight", { code: "ArrowRight", ctrl: true }),
        keyEvent("ArrowRight", { code: "ArrowRight", ctrl: true, shift: true }),
        keyEvent("Home", { code: "Home" }),
        keyEvent("Home", { code: "Home", shift: true }),
        keyEvent("End", { code: "End" }),
        keyEvent("End", { code: "End", shift: true }),
        keyEvent("Home", { code: "Home", ctrl: true }),
        keyEvent("Home", { code: "Home", ctrl: true, shift: true }),
        keyEvent("End", { code: "End", ctrl: true }),
        keyEvent("End", { code: "End", ctrl: true, shift: true }),
        keyEvent("PageUp", { code: "PageUp" }),
        keyEvent("PageUp", { code: "PageUp", shift: true }),
        keyEvent("PageDown", { code: "PageDown" }),
        keyEvent("PageDown", { code: "PageDown", shift: true }),
        keyEvent("a", { code: "KeyA", ctrl: true }),
        keyEvent("Backspace", { code: "Backspace" }),
        keyEvent("Delete", { code: "Delete" }),
        keyEvent("Backspace", { code: "Backspace", ctrl: true }),
        keyEvent("Delete", { code: "Delete", ctrl: true }),
        keyEvent("Enter", { code: "Enter" }),
        keyEvent("Tab", { code: "Tab" }),
        keyEvent("Tab", { code: "Tab", shift: true }),
        keyEvent("z", { code: "KeyZ", ctrl: true }),
        keyEvent("y", { code: "KeyY", ctrl: true }),
        keyEvent("c", { code: "KeyC", ctrl: true }),
        keyEvent("x", { code: "KeyX", ctrl: true }),
        keyEvent("v", { code: "KeyV", ctrl: true }),
        keyEvent("d", { code: "KeyD", ctrl: true }),
        keyEvent("l", { code: "KeyL", ctrl: true, shift: true }),
        keyEvent("ArrowUp", { code: "ArrowUp", alt: true }),
        keyEvent("ArrowDown", { code: "ArrowDown", alt: true }),
        keyEvent("ArrowUp", { code: "ArrowUp", alt: true, shift: true }),
        keyEvent("ArrowDown", { code: "ArrowDown", alt: true, shift: true }),
        keyEvent("k", { code: "KeyK", ctrl: true, shift: true }),
        keyEvent("/", { code: "Slash", ctrl: true }),
        keyEvent("f", { code: "KeyF", ctrl: true }),
        keyEvent("h", { code: "KeyH", ctrl: true }),
        keyEvent(" ", { code: "Space", ctrl: true }),
        keyEvent("F2", { code: "F2" }),
        keyEvent("F8", { code: "F8" }),
        keyEvent("F8", { code: "F8", shift: true }),
        keyEvent("F12", { code: "F12" }),
        keyEvent("[", { code: "BracketLeft", ctrl: true, shift: true }),
        keyEvent("]", { code: "BracketRight", ctrl: true, shift: true }),
        keyEvent("Escape", { code: "Escape" }),
      ];
      for (const evt of detachedKeys) {
        editor.handleKeyDown(evt);
      }
      await flushMicrotasks();

      // ViewZone update while detached does not throw
      editor.changeViewZones((acc) => {
        acc.addZone({ afterLineNumber: 1, heightInPx: 20 });
      });

      // Default construction with omitted options argument
      const defaultEd = track(new CodeEditor(null));
      expect(defaultEd.getValue()).toBe("");
    });
  });
});

describe("CodeEditor controllers while detached", () => {
  it("reports every per-model controller as null after setModel(null)", () => {
    const editor = createEditor(null, { value: "abc" });
    expect(editor.cursor).not.toBeNull();
    editor.setModel(null);

    expect({
      cursor: editor.cursor,
      viewport: editor.viewport,
      ime: editor.ime,
      tokenization: editor.tokenization,
      folding: editor.folding,
      find: editor.find,
      suggest: editor.suggest,
      hover: editor.hover,
      signatureHelp: editor.signatureHelp,
      codeActions: editor.codeActions,
      codeLens: editor.codeLens,
      inlayHints: editor.inlayHints,
      peek: editor.peek,
      rename: editor.rename,
    }).toEqual({
      cursor: null,
      viewport: null,
      ime: null,
      tokenization: null,
      folding: null,
      find: null,
      suggest: null,
      hover: null,
      signatureHelp: null,
      codeActions: null,
      codeLens: null,
      inlayHints: null,
      peek: null,
      rename: null,
    });
    editor.dispose();
  });
});
