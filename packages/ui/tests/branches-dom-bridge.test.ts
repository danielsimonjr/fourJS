import { describe, expect, it, vi } from "vitest";

import {
  CodeEditorDOMBridge,
  createEditorWidgetsCallbacks,
  type CodeEditorDOMBridgeHost,
  type CodeEditorWidgetWiringHost,
} from "../src/editor/code-editor-dom-bridge.js";

type Handler = (event: unknown) => void;

function target() {
  const handlers = new Map<string, Handler[]>();
  return {
    value: "",
    focus: vi.fn(),
    addEventListener(type: string, fn: Handler) {
      handlers.set(type, [...(handlers.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: Handler) {
      handlers.set(
        type,
        (handlers.get(type) ?? []).filter((h) => h !== fn),
      );
    },
    fire(type: string, event: object = {}) {
      const preventDefault = vi.fn();
      for (const fn of handlers.get(type) ?? []) {
        fn({ preventDefault, ...event });
      }
      return preventDefault;
    },
  };
}

interface Ime {
  composing: boolean;
  startComposition: ReturnType<typeof vi.fn>;
  updateComposition: ReturnType<typeof vi.fn>;
}

function setup(options: { rect?: boolean; value?: string } = {}) {
  const input = target();
  const root = Object.assign(
    target(),
    options.rect === false
      ? {}
      : { getBoundingClientRect: () => ({ left: 10, top: 20 }) },
  );
  const content = target();
  const doc = target();
  const ime: Ime = {
    composing: true,
    startComposition: vi.fn(),
    updateComposition: vi.fn(),
  };
  const cursor = {
    getSelection: () => "selection",
    setSelection: vi.fn(),
  };
  const session = {
    cursor,
    ime: {
      ...ime,
      isComposing: () => ime.composing,
      endComposition: vi.fn((text: string) => ({ selection: "end:" + text })),
      cancelComposition: vi.fn(() => "cancelled"),
    },
  };
  const state = {
    disposed: false,
    handled: true,
    hover: true,
    session: session as typeof session | null,
    position: { lineNumber: 1, column: 1 } as object | null,
    copy: "copied",
  };
  const host = {
    isDisposed: () => state.disposed,
    getOptions: () => ({ hover: { enabled: state.hover } }),
    getSession: () => state.session,
    isWidgetTarget: (t: unknown) => t === "widget",
    handleKeyDown: vi.fn(() => state.handled),
    handleKeyUp: vi.fn(),
    handleMouseDown: vi.fn(),
    handleMouseMove: vi.fn(() => ({ position: state.position })),
    handleMouseUp: vi.fn(),
    handleWheel: vi.fn(),
    handleContextMenu: vi.fn(),
    handleHoverAtPosition: vi.fn(),
    handleDOMFocus: vi.fn(),
    handleDOMBlur: vi.fn(),
    handleDOMPaste: vi.fn(),
    getSelectionTextForCopy: vi.fn(() => state.copy),
    handleDOMCut: vi.fn((write: (text: string) => void) => write("cut text")),
    type: vi.fn(),
    closeContextMenu: vi.fn(),
  };
  input.value = options.value ?? "";
  const bridge = new CodeEditorDOMBridge(
    {
      getRootElement: () => root,
      getInputElement: () => input,
      getContentLayer: () => content,
      getMinimapLayer: () => target(),
      getMinimapSliderElement: () => target(),
      getVerticalScrollbarLayer: () => target(),
      getVerticalScrollbarThumbElement: () => target(),
      getHorizontalScrollbarLayer: () => target(),
      getHorizontalScrollbarThumbElement: () => target(),
      getDocument: () => doc,
    } as never,
    host as unknown as CodeEditorDOMBridgeHost,
  );
  return { input, root, content, doc, host, state, session, ime, bridge };
}

const inputEvents = [
  "keydown",
  "keyup",
  "input",
  "compositionstart",
  "compositionupdate",
  "compositionend",
  "focus",
  "blur",
  "copy",
  "cut",
  "paste",
];
const rootEvents = [
  "keydown",
  "mousedown",
  "mousemove",
  "mouseup",
  "wheel",
  "contextmenu",
];

function hostCalls(host: Record<string, unknown>): number {
  return Object.values(host).reduce<number>(
    (sum, fn) => sum + (vi.isMockFunction(fn) ? fn.mock.calls.length : 0),
    0,
  );
}

describe("CodeEditorDOMBridge", () => {
  it("ignores every event while the host is disposed", () => {
    const { input, root, content, host, state } = setup({ value: "x" });
    state.disposed = true;
    const prevented = [
      ...inputEvents.map((type) => input.fire(type, { key: "Escape" })),
      ...rootEvents.map((type) => root.fire(type, { key: "Escape" })),
    ];
    content.fire("mouseleave");
    expect(hostCalls(host)).toBe(0);
    expect(prevented.every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(input.value).toBe("x");
  });

  it("removes its listeners once on disposal", () => {
    const { input, root, host, bridge } = setup();
    bridge.dispose();
    bridge.dispose();
    for (const type of inputEvents) input.fire(type, { key: "a" });
    for (const type of rootEvents) root.fire(type);
    expect(hostCalls(host)).toBe(0);
  });

  it("maps a key event without fields to empty key, code and modifiers", () => {
    const { input, host, state } = setup({ value: "z" });
    state.handled = false;
    const prevented = input.fire("keydown");
    input.fire("keyup");
    const empty = {
      key: "",
      code: "",
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    };
    expect(host.handleKeyDown).toHaveBeenCalledWith(empty);
    expect(host.handleKeyUp).toHaveBeenCalledWith(empty);
    expect(prevented).not.toHaveBeenCalled();
    expect(input.value).toBe("z");
  });

  it("leaves keys to the input method while it composes", () => {
    const { input, host } = setup({ value: "" });
    input.fire("keydown", { key: "a", isComposing: true });
    input.fire("compositionstart");
    input.fire("keydown", { key: "a" });
    input.value = "ka";
    input.fire("input");
    expect(host.handleKeyDown).not.toHaveBeenCalled();
    expect(host.type).not.toHaveBeenCalled();
  });

  it("types only a non-empty input value", () => {
    const { input, host } = setup();
    input.fire("input");
    (input as { value?: string }).value = undefined;
    input.fire("input");
    expect(host.type).not.toHaveBeenCalled();
    input.value = "q";
    input.fire("input");
    expect(host.type).toHaveBeenCalledWith("q");
    expect(input.value).toBe("");
  });

  it("composes against the session and commits the final text", () => {
    const { input, session, ime } = setup();
    input.fire("compositionstart");
    expect(ime.startComposition).toHaveBeenCalledWith("selection");
    input.fire("compositionupdate");
    expect(ime.updateComposition).toHaveBeenCalledWith("");
    input.value = "from value";
    input.fire("compositionend");
    expect(session.cursor.setSelection).toHaveBeenLastCalledWith(
      "end:from value",
      "ime",
    );
    (input as { value?: string }).value = undefined;
    input.fire("compositionend");
    expect(session.cursor.setSelection).toHaveBeenLastCalledWith(
      "cancelled",
      "ime",
    );
  });

  it("drops composition events without a session or without a composition", () => {
    const { input, state, session, ime } = setup();
    ime.composing = false;
    input.value = "late";
    input.fire("compositionend", { data: "late" });
    expect(input.value).toBe("");
    state.session = null;
    input.fire("compositionstart");
    input.fire("compositionupdate", { data: "x" });
    input.fire("compositionend", { data: "x" });
    expect(ime.startComposition).not.toHaveBeenCalled();
    expect(ime.updateComposition).not.toHaveBeenCalled();
    expect(session.cursor.setSelection).not.toHaveBeenCalled();
  });

  it("keeps the native clipboard action when no clipboard data exists", () => {
    const { input, host } = setup();
    const prevented = [
      input.fire("copy"),
      input.fire("copy", { clipboardData: null }),
      input.fire("cut", { clipboardData: {} }),
      input.fire("cut"),
      input.fire("paste"),
      input.fire("paste", { clipboardData: {} }),
      input.fire("paste", { clipboardData: { getData: () => "" } }),
    ];
    expect(prevented.every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(host.handleDOMCut).not.toHaveBeenCalled();
    expect(host.handleDOMPaste).not.toHaveBeenCalled();
  });

  it("moves plain text through the native clipboard", () => {
    const { input, host } = setup();
    const setData = vi.fn();
    const clipboardData = { setData, getData: () => "pasted" };
    expect(input.fire("copy", { clipboardData })).toHaveBeenCalled();
    expect(input.fire("cut", { clipboardData })).toHaveBeenCalled();
    expect(input.fire("paste", { clipboardData })).toHaveBeenCalled();
    expect(setData.mock.calls).toEqual([
      ["text/plain", "copied"],
      ["text/plain", "cut text"],
    ]);
    expect(host.handleDOMPaste).toHaveBeenCalledWith("pasted");
  });

  it("returns focus to the input when Escape from a widget is handled", () => {
    const { input, root, host, state } = setup();
    root.fire("keydown", { key: "Escape", target: input });
    root.fire("keydown", { key: "Enter" });
    expect(host.handleKeyDown).not.toHaveBeenCalled();
    state.handled = false;
    expect(root.fire("keydown", { key: "Escape" })).not.toHaveBeenCalled();
    expect(input.focus).not.toHaveBeenCalled();
    state.handled = true;
    expect(root.fire("keydown", { key: "Escape" })).toHaveBeenCalled();
    expect(input.focus).toHaveBeenCalledTimes(1);
  });

  it("uses default mouse fields and the page origin without a root box", () => {
    const { root, host } = setup({ rect: false });
    root.fire("mousedown");
    root.fire("mousemove");
    root.fire("mouseup");
    const flags = {
      button: 0,
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
    };
    expect(host.handleMouseDown).toHaveBeenCalledWith(0, 0, {
      ...flags,
      detail: 1,
    });
    expect(host.handleMouseMove).toHaveBeenCalledWith(0, 0, flags);
    expect(host.handleMouseUp).toHaveBeenCalledWith(0, 0, flags);
  });

  it("does not start a drag on a consumed event or a right button", () => {
    const { root, doc, host } = setup();
    root.fire("mousedown", { defaultPrevented: true });
    root.fire("mousedown", { target: "widget" });
    expect(host.handleMouseDown).not.toHaveBeenCalled();
    const prevented = root.fire("mousedown", {
      button: 2,
      clientX: 15,
      clientY: 27,
    });
    expect(prevented).not.toHaveBeenCalled();
    expect(host.handleMouseDown.mock.calls[0]?.slice(0, 2)).toEqual([5, 7]);
    doc.fire("mouseup");
    root.fire("mouseup", { target: "widget" });
    root.fire("mousemove", { target: "widget" });
    expect(host.handleMouseUp).not.toHaveBeenCalled();
    expect(host.handleMouseMove).not.toHaveBeenCalled();
  });

  it("follows a drag over widgets and ends it outside the editor", () => {
    const { root, doc, host } = setup();
    root.fire("mousedown");
    root.fire("mousemove", { target: "widget" });
    expect(host.handleMouseMove).toHaveBeenCalledTimes(1);
    expect(host.handleHoverAtPosition).not.toHaveBeenCalled();
    doc.fire("mouseup", { target: "widget", clientX: 30, clientY: 40 });
    expect(host.handleMouseUp).toHaveBeenCalledTimes(1);
    expect(host.handleMouseUp.mock.calls[0]?.slice(0, 2)).toEqual([20, 20]);
  });

  it("reports a hover once for each position until the pointer leaves", () => {
    const { root, content, host, state } = setup();
    const first = { lineNumber: 2, column: 3 };
    state.position = first;
    root.fire("mousemove");
    root.fire("mousemove");
    expect(host.handleHoverAtPosition).toHaveBeenCalledTimes(1);
    state.position = { lineNumber: 2, column: 4 };
    root.fire("mousemove");
    expect(host.handleHoverAtPosition).toHaveBeenCalledTimes(2);
    content.fire("mouseleave");
    root.fire("mousemove");
    expect(host.handleHoverAtPosition).toHaveBeenCalledTimes(3);
    state.position = null;
    root.fire("mousemove");
    state.position = first;
    state.hover = false;
    root.fire("mousemove");
    expect(host.handleHoverAtPosition).toHaveBeenCalledTimes(3);
  });

  it("leaves wheel and context menu on widgets to the widget", () => {
    const { root, host } = setup();
    expect(root.fire("wheel", { target: "widget" })).not.toHaveBeenCalled();
    expect(
      root.fire("contextmenu", { target: "widget" }),
    ).not.toHaveBeenCalled();
    expect(root.fire("wheel")).toHaveBeenCalled();
    root.fire("contextmenu", { clientX: 11, clientY: 22 });
    expect(host.handleWheel).toHaveBeenCalledWith(0, 0);
    expect(host.handleContextMenu.mock.calls).toEqual([[1, 2]]);
  });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function wiring() {
  const find = {
    state: {
      isReplaceRevealed: false,
      matchCase: false,
      wholeWord: false,
      isRegex: false,
      preserveCase: false,
      searchScope: null as unknown,
    },
    getState: () => find.state,
    updateState: vi.fn((patch: object) => Object.assign(find.state, patch)),
    findNext: vi.fn((): { range: string } | null => null),
    findPrevious: vi.fn((): { range: string } | null => null),
    replace: vi.fn((): { range: string } | null => null),
    replaceAll: vi.fn(),
    close: vi.fn(),
  };
  const session = {
    find,
    cursor: {
      empty: true,
      getSelection: () => ({
        isEmpty: () => session.cursor.empty,
        id: "sel",
      }),
      setSelection: vi.fn(),
    },
    codeActions: { applyAction: vi.fn(async () => {}) },
    rename: {
      setInputValue: vi.fn(),
      commit: vi.fn(async () => {}),
      cancel: vi.fn(),
    },
  };
  const palette = {
    selectedIndex: -1,
    items: [{ id: "first" }],
  };
  const state = { session: session as typeof session | null };
  const host = {
    getSession: () => state.session,
    focus: vi.fn(),
    revealRangeInCenter: vi.fn(),
    syncInteractiveDOM: vi.fn(),
    acceptSelectedSuggestion: vi.fn(async () => {}),
    commandPalette: {
      getState: () => palette,
      acceptSelected: vi.fn(async () => {}),
      close: vi.fn(),
    },
    paletteModel: { execute: vi.fn() },
  };
  const calls = createEditorWidgetsCallbacks(
    host as unknown as CodeEditorWidgetWiringHost,
  );
  return { host, session, find, palette, state, calls };
}

describe("createEditorWidgetsCallbacks", () => {
  it("changes nothing when the editor has no session", async () => {
    const { host, find, state, calls } = wiring();
    state.session = null;
    calls.suggest.onSelectIndex(0);
    calls.signatureHelp.onPrevOverload();
    calls.signatureHelp.onNextOverload();
    calls.find.onSearchChange("a");
    calls.find.onReplaceChange("b");
    calls.find.onToggleReplace();
    calls.find.onToggleMatchCase();
    calls.find.onToggleWholeWord();
    calls.find.onToggleRegex();
    calls.find.onTogglePreserveCase();
    calls.find.onToggleInSelection();
    calls.find.onFindNext();
    calls.find.onFindPrevious();
    calls.find.onReplaceOne();
    calls.find.onReplaceAll();
    calls.peek.onSelectIndex(0);
    calls.peek.onPrev();
    calls.peek.onNext();
    calls.rename.onInputChange("c");
    calls.rename.onCommit();
    calls.codeActions.onApplyIndex(0);
    await flush();
    expect(find.updateState).not.toHaveBeenCalled();
    expect(host.revealRangeInCenter).not.toHaveBeenCalled();
    expect(host.syncInteractiveDOM).not.toHaveBeenCalled();
    expect(host.focus).not.toHaveBeenCalled();
    calls.find.onClose();
    calls.peek.onClose();
    calls.rename.onCancel();
    expect(host.focus).toHaveBeenCalledTimes(3);
  });

  it("toggles each find option from its current value", () => {
    const { find, calls } = wiring();
    calls.find.onToggleReplace();
    calls.find.onToggleMatchCase();
    calls.find.onToggleWholeWord();
    calls.find.onToggleRegex();
    calls.find.onTogglePreserveCase();
    expect(find.state).toMatchObject({
      isReplaceRevealed: true,
      matchCase: true,
      wholeWord: true,
      isRegex: true,
      preserveCase: true,
    });
  });

  it("limits the search to a non-empty selection and releases it", () => {
    const { find, session, calls } = wiring();
    calls.find.onToggleInSelection();
    expect(find.state.searchScope).toBeNull();
    session.cursor.empty = false;
    calls.find.onToggleInSelection();
    expect(find.state.searchScope).toMatchObject([{ id: "sel" }]);
    calls.find.onToggleInSelection();
    expect(find.state.searchScope).toBeNull();
  });

  it("moves the selection only when the search has a match", () => {
    const { find, session, host, calls } = wiring();
    const run = () => {
      calls.find.onFindNext();
      calls.find.onFindPrevious();
      calls.find.onReplaceOne();
    };
    run();
    expect(session.cursor.setSelection).not.toHaveBeenCalled();
    find.findNext.mockReturnValue({ range: "n" });
    find.findPrevious.mockReturnValue({ range: "p" });
    find.replace.mockReturnValue({ range: "r" });
    run();
    expect(session.cursor.setSelection.mock.calls).toEqual([
      ["n", "find"],
      ["p", "find"],
      ["r", "find"],
    ]);
    expect(host.revealRangeInCenter.mock.calls).toEqual([["n"], ["p"], ["r"]]);
  });

  it("accepts a palette entry only when the index exists", async () => {
    const { host, palette, calls } = wiring();
    calls.commandPalette.onAcceptSelected();
    calls.commandPalette.onAcceptIndex(-1);
    calls.commandPalette.onAcceptIndex(1);
    expect(host.commandPalette.acceptSelected).not.toHaveBeenCalled();
    expect(host.paletteModel.execute).not.toHaveBeenCalled();
    palette.selectedIndex = 0;
    calls.commandPalette.onAcceptSelected();
    calls.commandPalette.onAcceptIndex(0);
    await flush();
    expect(host.paletteModel.execute).toHaveBeenCalledWith("first");
    expect(host.syncInteractiveDOM).toHaveBeenCalledTimes(2);
  });
});
