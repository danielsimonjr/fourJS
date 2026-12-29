import { describe, expect, it, vi } from "vitest";

import {
  ActionRegistry,
  CodeActionKind,
  CommandRegistry,
  CompletionItemKind,
  ContextKeyService,
  ContextMenuController,
  ContentWidgetPositionPreference,
  KeyCode,
  KeyMod,
  KeybindingService,
  MarkerSeverity,
  MarkerService,
  ModelRegistry,
  OverlayWidgetPositionPreference,
  Position,
  Range,
  Selection,
  ThemeService,
  Uri,
  createDiffEditor,
  createEditor,
  LanguageRegistry,
  renderMarkdownToElement,
  type EditorDOMDocumentLike,
  type EditorDOMElementLike,
  type EditorDOMStyleLike,
} from "../src/editor/index.js";
import {
  installAccessibilityMirror,
  type DocumentLike,
} from "../src/accessibility.js";
import { Panel } from "../src/panel.js";
import type { WidgetSkin } from "../src/widget.js";

// ---------------------------------------------------------------------------
// Interactive Fake DOM Harness (supports events, contains, focus, rects)
// ---------------------------------------------------------------------------

class FakeDOMElement implements EditorDOMElementLike {
  readonly tagName: string;
  textContent: string | null = null;
  className = "";
  readonly style: EditorDOMStyleLike;
  value = "";
  type = "";
  placeholder = "";
  disabled = false;
  clientWidth = 720;
  clientHeight = 400;
  scrollTop = 0;
  scrollLeft = 0;
  focused = false;
  selected = false;

  readonly ownerDocument: FakeDOMDocument;
  parent: FakeDOMElement | null = null;
  readonly #children: FakeDOMElement[] = [];
  readonly #attrs = new Map<string, string>();
  readonly #listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(tag: string, doc: FakeDOMDocument) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    const bag: EditorDOMStyleLike = {
      setProperty(name: string, val: string): void {
        bag[name] = val;
      },
    };
    this.style = bag;
  }

  get children(): ArrayLike<FakeDOMElement> {
    return this.#children;
  }

  setAttribute(name: string, value: string): void {
    this.#attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.#attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.#attrs.delete(name);
  }

  appendChild(child: EditorDOMElementLike): unknown {
    const fake = child as FakeDOMElement;
    if (fake.parent) {
      fake.remove();
    }
    fake.parent = this;
    this.#children.push(fake);
    return child;
  }

  removeChild(child: EditorDOMElementLike): unknown {
    const fake = child as FakeDOMElement;
    const idx = this.#children.indexOf(fake);
    if (idx >= 0) {
      this.#children.splice(idx, 1);
      fake.parent = null;
    }
    return child;
  }

  remove(): void {
    if (this.parent) {
      this.parent.removeChild(this);
    }
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const payload = { target: this, ...event };
    const set = this.#listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      fn(payload);
    }
  }

  listenerCount(type: string): number {
    return this.#listeners.get(type)?.size ?? 0;
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    for (const child of this.#children) {
      if (child.contains(other)) return true;
    }
    return false;
  }

  focus(): void {
    this.focused = true;
  }

  blur(): void {
    this.focused = false;
  }

  select(): void {
    this.selected = true;
  }

  scrollIntoView(): void {}

  getBoundingClientRect(): {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } {
    return {
      left: 10,
      top: 20,
      width: this.clientWidth,
      height: this.clientHeight,
    };
  }

  findByAttr(name: string, value: string): FakeDOMElement | null {
    if (this.getAttribute(name) === value) return this;
    for (const child of this.#children) {
      const hit = child.findByAttr(name, value);
      if (hit) return hit;
    }
    return null;
  }

  findAllByAttr(name: string, value?: string): FakeDOMElement[] {
    const out: FakeDOMElement[] = [];
    const attr = this.getAttribute(name);
    if (attr !== null && (value === undefined || attr === value)) {
      out.push(this);
    }
    for (const child of this.#children) {
      out.push(...child.findAllByAttr(name, value));
    }
    return out;
  }

  collectText(): string {
    let out = this.textContent ?? "";
    for (const child of this.#children) {
      out += child.collectText();
    }
    return out;
  }
}

class FakeDOMDocument implements EditorDOMDocumentLike {
  createElement(tag: string): FakeDOMElement {
    return new FakeDOMElement(tag, this);
  }
}

function createFakeHost(): { doc: FakeDOMDocument; host: FakeDOMElement } {
  const doc = new FakeDOMDocument();
  const host = doc.createElement("div");
  return { doc, host };
}

function createIsolatedServices() {
  return {
    models: new ModelRegistry(),
    themes: new ThemeService(),
    languages: new LanguageRegistry(),
    markers: new MarkerService(),
  };
}

// ---------------------------------------------------------------------------
// 1. ContextMenuController
// ---------------------------------------------------------------------------

describe("ContextMenuController", () => {
  it("collects, groups, sorts actions, inserts separators, navigates, and executes", async () => {
    const contextKeys = new ContextKeyService();
    const commands = new CommandRegistry();
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(commands, keybindings, contextKeys);

    const calls: string[] = [];
    actions.addAction({
      id: "act.copy",
      label: "Copy",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyC],
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 2,
      run: () => {
        calls.push("copy");
      },
    });
    actions.addAction({
      id: "act.def",
      label: "Go to Definition",
      keybindings: [KeyCode.F12],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1,
      run: () => {
        calls.push("def");
      },
    });
    actions.addAction({
      id: "act.cut",
      label: "Cut",
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 1,
      run: () => {
        calls.push("cut");
      },
    });
    actions.addAction({
      id: "act.hidden",
      label: "Disabled Action",
      precondition: "neverTrue",
      contextMenuGroupId: "navigation",
      run: () => {
        calls.push("hidden");
      },
    });
    actions.addAction({
      id: "act.nomenu",
      label: "Not In Context Menu",
      run: () => {},
    });

    const menu = new ContextMenuController(actions, keybindings);
    const states: boolean[] = [];
    menu.onDidChangeState((s) => states.push(s.visible));

    const openState = menu.open(40, 60, new Position(1, 3));
    expect(openState.visible).toBe(true);
    expect(openState.items.map((i) => i.id)).toEqual([
      "act.def",
      "act.cut",
      "act.copy",
    ]);
    expect(openState.items[0].separatorBefore).toBe(false);
    expect(openState.items[0].keybindingLabel).toBe("F12");
    expect(openState.items[1].separatorBefore).toBe(true);
    expect(openState.items[2].separatorBefore).toBe(false);
    expect(openState.items[2].keybindingLabel).toContain("C");

    menu.selectNext();
    expect(menu.getState().selectedIndex).toBe(1);
    menu.selectLast();
    expect(menu.getState().selectedIndex).toBe(2);
    menu.selectFirst();
    expect(menu.getState().selectedIndex).toBe(0);
    menu.selectPrev();
    expect(menu.getState().selectedIndex).toBe(2);
    menu.selectIndex(1);
    expect(menu.getState().selectedIndex).toBe(1);

    const ran = await menu.acceptSelected();
    expect(ran).toBe(true);
    expect(calls).toEqual(["cut"]);
    expect(menu.getState().visible).toBe(false);
    expect(states[0]).toBe(true);
    expect(states[states.length - 1]).toBe(false);

    expect(await menu.acceptSelected()).toBe(false);
    menu.dispose();
    expect(menu.open(0, 0).visible).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Safe Markdown DOM Rendering (Zero innerHTML / XSS-safe)
// ---------------------------------------------------------------------------

describe("renderMarkdownToElement", () => {
  it("renders headings, code fences, inline formatting, safe links, and escapes raw HTML safely", () => {
    const { doc, host } = createFakeHost();
    renderMarkdownToElement(doc, host, [
      {
        value: [
          "## Function `add`",
          "Computes **sum** via [docs](https://example.com) and ignores [bad](javascript:alert(1)).",
          "---",
          "```ts",
          "function add(a: number, b: number): number",
          "```",
          "<img src=x onerror=alert(1)><script>evil()</script>",
        ].join("\n"),
      },
    ]);

    const fullText = host.collectText();
    expect(fullText).toContain("Function add");
    expect(fullText).toContain("Computes sum via docs");
    expect(fullText).toContain("function add(a: number, b: number): number");
    expect(fullText).toContain("<img src=x onerror=alert(1)>");

    // Safe link rendered as <a>, unsafe javascript: link rendered as plain <span>
    const links = host.findAllByAttr("href");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://example.com");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");

    // No raw <img> or <script> elements ever created!
    const allTags: string[] = [];
    const walk = (el: FakeDOMElement): void => {
      allTags.push(el.tagName);
      for (let i = 0; i < el.children.length; i++) walk(el.children[i]);
    };
    walk(host);
    expect(allTags).not.toContain("IMG");
    expect(allTags).not.toContain("SCRIPT");
    expect(allTags).toContain("PRE");
    expect(allTags).toContain("CODE");
    expect(allTags).toContain("STRONG");
  });
});

// ---------------------------------------------------------------------------
// 3. Default Interactive Browser Widgets wired into CodeEditor
// ---------------------------------------------------------------------------

describe("CodeEditor default interactive browser widgets", () => {
  it("renders and operates Suggest list, Hover card, and Signature Help interactively", async () => {
    const { host } = createFakeHost();
    const services = createIsolatedServices();

    services.languages.registerCompletionItemProvider("typescript", {
      triggerCharacters: ["."],
      provideCompletionItems() {
        return {
          suggestions: [
            {
              label: "alpha",
              kind: CompletionItemKind.Function,
              insertText: "alpha()",
              detail: "(): void",
              documentation: { value: "Runs **alpha** helper." },
              range: new Range(1, 5, 1, 5),
            },
            {
              label: "beta",
              kind: CompletionItemKind.Variable,
              insertText: "beta",
              detail: "number",
              range: new Range(1, 5, 1, 5),
            },
          ],
        };
      },
    });

    services.languages.registerHoverProvider("typescript", {
      provideHover() {
        return {
          contents: [{ value: "```ts\nconst demo: number\n```\nDemo value." }],
        };
      },
    });

    services.languages.registerSignatureHelpProvider("typescript", {
      signatureHelpTriggerCharacters: ["("],
      signatureHelpRetriggerCharacters: [","],
      provideSignatureHelp() {
        return {
          value: {
            activeSignature: 0,
            activeParameter: 1,
            signatures: [
              {
                label: "add(a: number, b: number): number",
                documentation: { value: "Adds two numbers." },
                parameters: [
                  { label: "a: number", documentation: "First operand" },
                  { label: "b: number", documentation: "Second operand" },
                ],
              },
              {
                label: "add(a: string, b: string): string",
                parameters: [{ label: "a: string" }, { label: "b: string" }],
              },
            ],
          },
          dispose: () => {},
        };
      },
    });

    const ed = createEditor(
      host,
      {
        value: "obj.\nadd(1, 2)\n",
        language: "typescript",
        theme: "vs-dark",
      },
      services,
    );
    ed.layout({ width: 720, height: 360 });
    ed.setPosition(new Position(1, 5));

    // --- Suggest widget ---
    await ed.suggest!.trigger(new Position(1, 5));
    const suggestEl = host.findByAttr("data-four-editor-widget", "suggest")!;
    expect(suggestEl.style.display).toBe("flex");
    const options = suggestEl.findAllByAttr("role", "option");
    expect(options).toHaveLength(2);
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    expect(suggestEl.collectText()).toContain("Runs alpha helper.");

    // Click second suggestion to accept it into the model
    options[1].dispatchEvent("mousedown", { preventDefault: vi.fn() });
    await Promise.resolve();
    expect(ed.getModel()!.getLineContent(1)).toBe("obj.beta");
    expect(suggestEl.style.display).toBe("none");

    // --- Hover card (including diagnostic marker aggregation) ---
    services.markers.setModelMarkers(ed.getModel()!, "lint", [
      {
        severity: MarkerSeverity.Warning,
        message: "Demo diagnostic warning",
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 8,
      },
    ]);
    await ed.hover!.showAtPosition(new Position(1, 2));
    const hoverEl = host.findByAttr("data-four-editor-widget", "hover")!;
    expect(hoverEl.style.display).toBe("block");
    expect(hoverEl.getAttribute("role")).toBe("tooltip");
    expect(hoverEl.collectText()).toContain("Demo diagnostic warning");
    expect(hoverEl.collectText()).toContain("Demo value.");

    ed.handleKeyDown({
      key: "Escape",
      code: "Escape",
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    expect(hoverEl.style.display).toBe("none");

    // --- Signature help ---
    await ed.signatureHelp!.trigger(new Position(2, 8));
    const sigEl = host.findByAttr("data-four-editor-widget", "signature-help")!;
    expect(sigEl.style.display).toBe("block");
    expect(sigEl.getAttribute("role")).toBe("region");
    const activeParam = sigEl.findByAttr("data-active-param", "true")!;
    expect(activeParam.textContent).toBe("b: number");
    expect(sigEl.findByAttr("data-sig-role", "counter")!.textContent).toBe(
      "1/2",
    );

    // Switch overload via button click
    sigEl.findByAttr("data-sig-action", "next")!.dispatchEvent("click");
    expect(sigEl.findByAttr("data-sig-role", "counter")!.textContent).toBe(
      "2/2",
    );
    expect(sigEl.collectText()).toContain("a: string, b: string");

    sigEl.findByAttr("data-sig-action", "prev")!.dispatchEvent("click");
    expect(sigEl.findByAttr("data-sig-role", "counter")!.textContent).toBe(
      "1/2",
    );

    ed.dispose();
  });

  it("renders and operates Find/Replace bar and Command Palette interactively", async () => {
    const { host } = createFakeHost();
    const services = createIsolatedServices();
    const customSpy = vi.fn();

    const ed = createEditor(
      host,
      {
        value: "foo bar\nFOO baz\nfoo qux",
        language: "plaintext",
      },
      services,
    );
    ed.layout({ width: 720, height: 360 });
    ed.addAction({
      id: "custom.ping",
      label: "Ping Custom Action",
      run: customSpy,
    });

    // Open Find/Replace via Ctrl+H
    ed.handleKeyDown({
      key: "h",
      code: "KeyH",
      modifiers: { ctrl: true, shift: false, alt: false, meta: false },
    });
    const findEl = host.findByAttr("data-four-editor-widget", "find")!;
    expect(findEl.style.display).toBe("flex");
    expect(findEl.getAttribute("role")).toBe("dialog");

    const findInput = findEl.findByAttr("data-four-editor-find", "input")!;
    findInput.value = "foo";
    findInput.dispatchEvent("input");

    const countEl = findEl.findByAttr("data-four-editor-find", "count")!;
    expect(countEl.textContent).toBe("1 of 3");

    // Toggle Match Case
    const caseBtn = findEl.findByAttr("data-four-editor-find", "match-case")!;
    caseBtn.dispatchEvent("click");
    expect(caseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(countEl.textContent).toBe("1 of 2");

    // Replace All
    const replaceInput = findEl.findByAttr(
      "data-four-editor-find",
      "replace-input",
    )!;
    replaceInput.value = "HELLO";
    replaceInput.dispatchEvent("input");
    findEl
      .findByAttr("data-four-editor-find", "replace-all")!
      .dispatchEvent("click");
    expect(ed.getValue()).toBe("HELLO bar\nFOO baz\nHELLO qux");

    // Close find via Escape inside findInput
    findInput.dispatchEvent("keydown", {
      key: "Escape",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(findEl.style.display).toBe("none");

    // Open Command Palette via F1
    ed.handleKeyDown({
      key: "F1",
      code: "F1",
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    const paletteEl = host.findByAttr(
      "data-four-editor-widget",
      "command-palette",
    )!;
    expect(paletteEl.style.display).toBe("flex");
    const palInput = paletteEl.findByAttr("data-four-editor-palette", "input")!;
    expect(palInput.getAttribute("role")).toBe("combobox");

    palInput.value = "Ping Custom";
    palInput.dispatchEvent("input");
    const palOptions = paletteEl.findAllByAttr("role", "option");
    expect(palOptions.length).toBeGreaterThanOrEqual(1);
    expect(palOptions[0].collectText()).toContain("Ping Custom Action");

    // Execute via Enter
    palInput.dispatchEvent("keydown", {
      key: "Enter",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    await Promise.resolve();
    expect(customSpy).toHaveBeenCalledTimes(1);
    expect(paletteEl.style.display).toBe("none");

    ed.dispose();
  });

  it("renders and operates Peek panel, Context Menu, Rename box, and Code Action menu", async () => {
    const { host } = createFakeHost();
    const services = createIsolatedServices();
    const uri = Uri.parse("file:///demo.ts");
    const model = services.models.createModel(
      "function targetFn() {}\nconst x = targetFn();\nconst y = targetFn();\n",
      "typescript",
      uri,
    );

    services.languages.registerDefinitionProvider("typescript", {
      provideDefinition() {
        return [
          { uri, range: new Range(1, 10, 1, 18) },
          { uri, range: new Range(3, 11, 3, 19) },
        ];
      },
    });
    services.languages.registerRenameProvider("typescript", {
      provideRenameEdits(_m, _pos, newName) {
        return {
          edits: [
            {
              resource: uri,
              textEdit: {
                range: new Range(1, 10, 1, 18),
                text: newName,
              },
            },
          ],
        };
      },
    });
    services.languages.registerCodeActionProvider("typescript", {
      provideCodeActions() {
        return {
          actions: [
            {
              title: "Prefix with export",
              kind: CodeActionKind.QuickFix,
              edit: {
                edits: [
                  {
                    resource: uri,
                    textEdit: {
                      range: new Range(1, 1, 1, 1),
                      text: "export ",
                    },
                  },
                ],
              },
            },
          ],
        };
      },
    });

    const ed = createEditor(host, { model }, services);
    ed.layout({ width: 720, height: 360 });
    ed.setPosition(new Position(2, 12));

    // --- Peek panel ---
    await ed.peek!.peekDefinition(new Position(2, 12));
    const peekEl = host.findByAttr("data-four-editor-widget", "peek")!;
    expect(peekEl.style.display).toBe("flex");
    expect(peekEl.getAttribute("role")).toBe("region");
    const peekOptions = peekEl.findAllByAttr("role", "option");
    expect(peekOptions).toHaveLength(2);
    expect(peekEl.collectText()).toContain("function targetFn()");

    // Select second result and click Open to jump cursor
    peekOptions[1].dispatchEvent("click");
    expect(peekOptions[1].getAttribute("aria-selected")).toBe("false"); // re-rendered
    const refreshedOptions = peekEl.findAllByAttr("role", "option");
    expect(refreshedOptions[1].getAttribute("aria-selected")).toBe("true");
    peekEl.findByAttr("data-four-editor-peek", "open")!.dispatchEvent("click");
    expect(peekEl.style.display).toBe("none");
    expect(ed.getPosition()!.lineNumber).toBe(3);

    // --- Context Menu via right-click DOM event ---
    const rootEl = ed.domRenderer!.getRootElement() as FakeDOMElement;
    rootEl.dispatchEvent("contextmenu", {
      clientX: 120,
      clientY: 80,
      preventDefault: vi.fn(),
    });
    const menuEl = host.findByAttr("data-four-editor-widget", "context-menu")!;
    expect(menuEl.style.display).toBe("block");
    expect(menuEl.getAttribute("role")).toBe("menu");
    const menuItems = menuEl.findAllByAttr("role", "menuitem");
    expect(menuItems.length).toBeGreaterThanOrEqual(5);
    const findMenuItem = menuItems.find(
      (item) => item.getAttribute("data-action-id") === "actions.find",
    )!;
    expect(findMenuItem).toBeDefined();
    findMenuItem.dispatchEvent("mousedown", { preventDefault: vi.fn() });
    await Promise.resolve();
    expect(menuEl.style.display).toBe("none");
    expect(ed.find!.getState().isRevealed).toBe(true);
    ed.find!.close();

    // --- Inline Rename ---
    await ed.rename!.startRename(new Position(1, 12));
    const renameEl = host.findByAttr("data-four-editor-widget", "rename")!;
    expect(renameEl.style.display).toBe("flex");
    const renameInput = renameEl.findByAttr(
      "data-four-editor-rename",
      "input",
    )!;
    renameInput.value = "renamedFn";
    renameInput.dispatchEvent("input");
    renameInput.dispatchEvent("keydown", {
      key: "Enter",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    await vi.waitFor(() => {
      expect(model.getLineContent(1)).toBe("function renamedFn() {}");
    });
    expect(renameEl.style.display).toBe("none");

    // --- Code Actions menu ---
    await ed.codeActions!.refresh(new Range(1, 1, 1, 10));
    ed.codeActions!.openMenu();
    const actionEl = host.findByAttr(
      "data-four-editor-widget",
      "code-actions",
    )!;
    expect(actionEl.style.display).toBe("block");
    const actionItem = actionEl.findAllByAttr("role", "menuitem")[0];
    actionItem.dispatchEvent("mousedown", { preventDefault: vi.fn() });
    await vi.waitFor(() => {
      expect(model.getLineContent(1)).toBe("export function renamedFn() {}");
    });

    ed.dispose();
    model.dispose();
  });

  it("cancels editor language edits when read-only changes without locking a shared model", async () => {
    const services = createIsolatedServices();
    const model = services.models.createModel("foo", "typescript");
    const position = new Position(1, 1);
    const range = new Range(1, 1, 1, 4);
    const edit = {
      edits: [{ resource: model.uri, textEdit: { range, text: "bar" } }],
    };
    services.languages.registerCompletionItemProvider("typescript", {
      provideCompletionItems() {
        return {
          suggestions: [
            {
              label: "bar",
              kind: CompletionItemKind.Variable,
              insertText: "bar",
              range,
            },
          ],
        };
      },
      resolveCompletionItem(item) {
        return Promise.resolve(item);
      },
    });
    services.languages.registerRenameProvider("typescript", {
      provideRenameEdits() {
        return Promise.resolve(edit);
      },
    });
    services.languages.registerCodeActionProvider("typescript", {
      provideCodeActions() {
        return { actions: [{ title: "Change" }] };
      },
      resolveCodeAction(action) {
        return Promise.resolve({ ...action, edit });
      },
    });
    const ed = createEditor(
      createFakeHost().host,
      { model, readOnly: true },
      services,
    );
    expect((await ed.suggest!.trigger(position)).visible).toBe(false);
    expect((await ed.rename!.startRename(position)).visible).toBe(false);
    expect((await ed.codeActions!.refresh(range)).actions).toHaveLength(0);
    ed.updateOptions({ readOnly: false });
    await ed.suggest!.trigger(position);
    await ed.rename!.startRename(position);
    ed.rename!.setInputValue("bar");
    await ed.codeActions!.refresh(range);
    const suggestion = ed.suggest!.acceptSelected();
    const rename = ed.rename!.commit();
    const fix = ed.codeActions!.applyAction();
    ed.updateOptions({ readOnly: true });
    expect((await suggestion).inserted).toBe(false);
    expect((await rename).applied).toBe(false);
    expect(await fix).toBe(false);
    expect(ed.getValue()).toBe("foo");
    model.setValue("ext");
    expect(ed.getValue()).toBe("ext");
    ed.updateOptions({ readOnly: false });
    await ed.suggest!.trigger(position);
    expect((await ed.suggest!.acceptSelected()).inserted).toBe(true);
    expect(ed.getValue()).toBe("bar");
    ed.dispose();
    model.dispose();
  });

  it("composes at the current selection, restores cancelled text, and ignores a stale commit", () => {
    const { host } = createFakeHost();
    const services = createIsolatedServices();
    const ed = createEditor(host, { value: "first\na cat!" }, services);
    const input = ed.domRenderer!.getInputElement() as FakeDOMElement;
    const moved = vi.fn();
    ed.onMouseMove(moved);
    const selected = new Range(2, 3, 2, 6);
    ed.setSelection(selected);
    input.dispatchEvent("compositionstart");
    input.dispatchEvent("compositionupdate", { data: "mao" });
    expect(ed.getValue()).toBe("first\na mao!");
    input.dispatchEvent("compositionend", { data: "" });
    expect(ed.getValue()).toBe("first\na cat!");
    expect(selected.equalsRange(ed.getSelection())).toBe(true);
    input.dispatchEvent("compositionstart");
    input.dispatchEvent("compositionupdate", { data: "mao" });
    input.dispatchEvent("compositionend", { data: "猫" });
    expect(ed.getValue()).toBe("first\na 猫!");
    expect(ed.getPosition()).toEqual(new Position(2, 4));
    expect(moved).not.toHaveBeenCalled();
    ed.getModel()!.undo();
    expect(ed.getValue()).toBe("first\na cat!");
    input.dispatchEvent("compositionstart");
    input.dispatchEvent("compositionupdate", { data: "shi" });
    const next = services.models.createModel("second", "plaintext");
    ed.setModel(next);
    input.dispatchEvent("compositionend", { data: "世" });
    expect(ed.getValue()).toBe("second");
    ed.dispose();
    next.dispose();
  });

  it("leaves copy, cut and paste shortcuts to the browser and honors a custom binding", () => {
    const { host } = createFakeHost();
    const ed = createEditor(host, { value: "keep" }, createIsolatedServices());
    const input = ed.domRenderer!.getInputElement() as FakeDOMElement;
    ed.setSelection(new Range(1, 1, 1, 5));
    const preventDefault = vi.fn();
    for (const key of ["c", "x", "v"]) {
      input.dispatchEvent("keydown", {
        key,
        code: "Key" + key.toUpperCase(),
        ctrlKey: true,
        preventDefault,
      });
    }
    expect(preventDefault).not.toHaveBeenCalled();
    expect(ed.getValue()).toBe("keep");
    const override = vi.fn();
    ed.addCommand(KeyMod.CtrlCmd | KeyCode.KeyV, override);
    input.dispatchEvent("keydown", {
      key: "v",
      code: "KeyV",
      ctrlKey: true,
      preventDefault,
    });
    expect(override).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    ed.dispose();
  });

  it("round-trips every selected range through native clipboard events", () => {
    const { host } = createFakeHost();
    const text = "first one\nsecond two";
    const ed = createEditor(host, { value: text }, createIsolatedServices());
    const input = ed.domRenderer!.getInputElement() as FakeDOMElement;
    ed.setSelections([new Selection(1, 7, 1, 10), new Selection(2, 8, 2, 11)]);
    let payload = "";
    const clipboardData = {
      setData: (_format: string, value: string) => {
        payload = value;
      },
      getData: () => payload,
    };
    input.dispatchEvent("copy", { clipboardData });
    expect(payload).toBe("one\ntwo");
    input.dispatchEvent("cut");
    expect(() =>
      input.dispatchEvent("cut", {
        clipboardData: {
          setData() {
            throw new Error("clipboard unavailable");
          },
        },
      }),
    ).toThrow("clipboard unavailable");
    expect(ed.getValue()).toBe(text);
    payload = "";
    input.dispatchEvent("cut", { clipboardData });
    expect(payload).toBe("one\ntwo");
    expect(ed.getValue()).toBe("first \nsecond ");
    input.dispatchEvent("paste", { clipboardData });
    expect(ed.getValue()).toBe(text);
    ed.dispose();
  });

  it("replaces the active result and selects the next result even when the caret was elsewhere", () => {
    const { host } = createFakeHost();
    const ed = createEditor(
      host,
      { value: "foofoo foo" },
      createIsolatedServices(),
    );
    ed.find!.open("foo", true);
    ed.find!.updateState({ replaceString: "X" });
    ed.setPosition(new Position(1, 8));
    host.findByAttr("data-four-editor-find", "replace")!.dispatchEvent("click");
    expect(ed.getValue()).toBe("Xfoo foo");
    expect(ed.getSelection()).toMatchObject({ startColumn: 2, endColumn: 5 });
    host.findByAttr("data-four-editor-find", "replace")!.dispatchEvent("click");
    expect(ed.getValue()).toBe("XX foo");
    expect(ed.getSelection()).toMatchObject({ startColumn: 4, endColumn: 7 });
    ed.dispose();
  });

  it("bridges live DOM keyboard, wheel, clipboard, IME, external widgets, and fourJS WidgetSkin surfaces", () => {
    const { doc, host } = createFakeHost();
    const services = createIsolatedServices();

    const ed = createEditor(
      host,
      {
        value: "hello\nworld\n",
        language: "plaintext",
      },
      services,
    );
    ed.layout({ width: 720, height: 360 });

    // Attach a fourJS WidgetSkin to the Find and Command Palette UIWidget surfaces
    const findContentChanges = vi.fn();
    const paletteContentChanges = vi.fn();
    const findSkin: WidgetSkin = {
      onContentChange: findContentChanges,
    };
    const paletteSkin: WidgetSkin = {
      onContentChange: paletteContentChanges,
    };
    ed.widgetSurfaces.find.skin = findSkin;
    ed.widgetSurfaces["command-palette"].skin = paletteSkin;

    // Closed surfaces are hidden & disabled so they never intercept picking
    expect(ed.widgetSurfaces.find.visible).toBe(false);
    expect(ed.widgetSurfaces.find.enabled).toBe(false);
    expect(ed.widgetSurfaces["command-palette"].visible).toBe(false);

    // Opening Find updates the fourJS UIWidget surface & notifies its WidgetSkin
    ed.find!.open("hello", false);
    expect(ed.widgetSurfaces.find.visible).toBe(true);
    expect(ed.widgetSurfaces.find.enabled).toBe(true);
    expect(findContentChanges).toHaveBeenCalled();

    // Opening Command Palette updates its fourJS UIWidget surface & mirror
    const rootPanel = new Panel({ width: 720, height: 360 });
    rootPanel.add(ed);
    const mirror = installAccessibilityMirror(rootPanel, {
      document: doc as unknown as DocumentLike,
    });
    ed.commandPalette.open();
    mirror.syncAll();
    expect(ed.widgetSurfaces["command-palette"].visible).toBe(true);
    expect(paletteContentChanges).toHaveBeenCalled();
    ed.commandPalette.close();
    ed.find!.close();
    mirror.dispose();

    // Live DOM bridge typing, paste, wheel, focus, blur
    const inputEl = ed.domRenderer!.getInputElement() as FakeDOMElement;
    const rootEl = ed.domRenderer!.getRootElement() as FakeDOMElement;
    inputEl.dispatchEvent("focus");
    expect(ed.hasTextFocus()).toBe(true);

    inputEl.dispatchEvent("keydown", {
      key: "A",
      code: "KeyA",
      preventDefault: vi.fn(),
    });
    expect(ed.getModel()!.getLineContent(1)).toBe("Ahello");

    inputEl.dispatchEvent("paste", {
      clipboardData: { getData: () => "!" },
      preventDefault: vi.fn(),
    });
    expect(ed.getModel()!.getLineContent(1)).toBe("A!hello");

    rootEl.dispatchEvent("wheel", {
      deltaX: 0,
      deltaY: 40,
      preventDefault: vi.fn(),
    });

    // External ContentWidget & OverlayWidget DOM mounting
    const cwNode = doc.createElement("div");
    cwNode.setAttribute("data-custom", "content-w");
    const cw = {
      getId: () => "cw-1",
      getDomNode: () => cwNode,
      getPosition: () => ({
        position: new Position(1, 1),
        preference: [ContentWidgetPositionPreference.BELOW],
      }),
    };
    ed.addContentWidget(cw);
    expect(host.findByAttr("data-custom", "content-w")).toBe(cwNode);
    ed.removeContentWidget(cw);
    expect(host.findByAttr("data-custom", "content-w")).toBeNull();

    const owNode = doc.createElement("div");
    owNode.setAttribute("data-custom", "overlay-w");
    const ow = {
      getId: () => "ow-1",
      getDomNode: () => owNode,
      getPosition: () => ({
        preference: OverlayWidgetPositionPreference.TOP_RIGHT_CORNER,
      }),
    };
    ed.addOverlayWidget(ow);
    expect(host.findByAttr("data-custom", "overlay-w")).toBe(owNode);
    ed.removeOverlayWidget(ow);
    expect(host.findByAttr("data-custom", "overlay-w")).toBeNull();

    inputEl.dispatchEvent("blur");
    expect(ed.hasTextFocus()).toBe(false);

    // Disposal removes root DOM and detaches listeners cleanly
    ed.dispose();
    expect(host.children.length).toBe(0);
    expect(inputEl.listenerCount("keydown")).toBe(0);
    expect(rootEl.listenerCount("contextmenu")).toBe(0);
  });

  it("renders DiffEditor inline deleted view zones and supports interactive sash drag-resizing", () => {
    const { host } = createFakeHost();
    const services = createIsolatedServices();
    const orig = services.models.createModel("one\ntwo\nthree\n", "plaintext");
    const mod = services.models.createModel(
      "one\nTWO\nthree\nfour\n",
      "plaintext",
    );

    const diff = createDiffEditor(
      host,
      { renderSideBySide: true, enableSplitViewResizing: true },
      services,
    );
    diff.setModel({ original: orig, modified: mod });
    diff.layout({ width: 800, height: 300 });

    const sash = host.findByAttr("data-four-diff-editor", "sash")!;
    expect(sash).not.toBeNull();
    expect(sash.getAttribute("role")).toBe("separator");

    // Drag sash to 30% width
    const diffRoot = host.findByAttr("data-four-diff-editor", "root")!;
    sash.dispatchEvent("mousedown", { preventDefault: vi.fn() });
    diffRoot.dispatchEvent("mousemove", { clientX: 250 });
    diffRoot.dispatchEvent("mouseup");
    expect(diff.getDiffOptions().splitViewDefaultRatio).toBeCloseTo(
      (250 - 10) / 720,
      2,
    );

    // Switch to inline mode and verify inline-deleted view zone is mounted in DOM
    diff.updateOptions({ renderSideBySide: false });
    diff.layout({ width: 800, height: 300 });
    const inlineDeleted = host.findByAttr(
      "data-four-diff-zone",
      "inline-deleted",
    );
    expect(inlineDeleted).not.toBeNull();
    expect(inlineDeleted!.textContent).toBe("two");

    diff.dispose();
    orig.dispose();
    mod.dispose();
    expect(host.children.length).toBe(0);
  });

  it("exercises full keyboard/button coverage across Find, Palette, Peek, ContextMenu, Rename, SignatureHelp, and DOM bridge", async () => {
    const { doc, host } = createFakeHost();
    const services = createIsolatedServices();
    const uri = Uri.parse("file:///full-cov.ts");
    const model = services.models.createModel(
      "alpha beta\nalpha gamma\nfn(a, b)\n",
      "typescript",
      uri,
    );

    services.languages.registerCompletionItemProvider("typescript", {
      triggerCharacters: ["."],
      provideCompletionItems() {
        return {
          suggestions: [
            {
              label: "itemOne",
              kind: CompletionItemKind.Property,
              insertText: "itemOne",
              range: new Range(1, 1, 1, 1),
            },
            {
              label: "itemTwo",
              kind: CompletionItemKind.Method,
              insertText: "itemTwo",
              range: new Range(1, 1, 1, 1),
            },
          ],
        };
      },
    });
    services.languages.registerSignatureHelpProvider("typescript", {
      signatureHelpTriggerCharacters: ["("],
      signatureHelpRetriggerCharacters: [","],
      provideSignatureHelp() {
        return {
          value: {
            activeSignature: 0,
            activeParameter: 0,
            signatures: [
              {
                label: "fn(a: number, b: number)",
                parameters: [{ label: [3, 12] }, { label: [14, 23] }],
              },
              {
                label: "fn(x: string)",
                parameters: [{ label: "x: string" }],
              },
            ],
          },
          dispose: () => {},
        };
      },
    });
    services.languages.registerDefinitionProvider("typescript", {
      provideDefinition() {
        return [
          { uri, range: new Range(1, 1, 1, 6) },
          { uri, range: new Range(2, 1, 2, 6) },
        ];
      },
    });
    services.languages.registerReferenceProvider("typescript", {
      provideReferences() {
        return [
          { uri, range: new Range(1, 1, 1, 6) },
          { uri, range: new Range(2, 1, 2, 6) },
        ];
      },
    });
    services.languages.registerHoverProvider("typescript", {
      provideHover() {
        return { contents: [{ value: "Hover doc" }] };
      },
    });
    services.languages.registerRenameProvider("typescript", {
      provideRenameEdits() {
        return { edits: [] };
      },
    });
    services.languages.registerCodeActionProvider("typescript", {
      provideCodeActions() {
        return {
          actions: [
            { title: "Action A", kind: CodeActionKind.QuickFix },
            {
              title: "Action B",
              kind: CodeActionKind.QuickFix,
              disabled: "not available",
            },
          ],
        };
      },
    });

    const ed = createEditor(host, { model }, services);
    ed.layout({ width: 720, height: 360 });

    const rootEl = ed.domRenderer!.getRootElement() as FakeDOMElement;
    const inputEl = ed.domRenderer!.getInputElement() as FakeDOMElement;
    const contentEl = ed.domRenderer!.getContentLayer() as FakeDOMElement;

    // Auto-trigger suggest & signature help on trigger characters
    ed.setPosition(new Position(1, 1));
    ed.type(".");
    ed.type("(");
    ed.type(",");
    await vi.waitFor(() => {
      expect(ed.signatureHelp!.getState().visible).toBe(true);
    });
    ed.suggest!.cancel();

    // Keyboard Up/Down switches signature overloads; Escape hides
    const noMods = { ctrl: false, shift: false, alt: false, meta: false };
    ed.handleKeyDown({
      key: "ArrowDown",
      code: "ArrowDown",
      modifiers: noMods,
    });
    expect(ed.signatureHelp!.getState().activeSignature).toBe(1);
    ed.handleKeyDown({ key: "ArrowUp", code: "ArrowUp", modifiers: noMods });
    expect(ed.signatureHelp!.getState().activeSignature).toBe(0);

    // Fallback Escape on rootEl when a widget button holds focus
    const sigNextBtn = host.findByAttr("data-sig-action", "next")!;
    sigNextBtn.dispatchEvent("mousedown", { preventDefault: vi.fn() });
    rootEl.dispatchEvent("keydown", {
      key: "Escape",
      code: "Escape",
      target: sigNextBtn,
      preventDefault: vi.fn(),
    });
    expect(ed.signatureHelp!.getState().visible).toBe(false);

    // Trigger hover via Ctrl+K Ctrl+I chord & trigger parameter hints via Ctrl+Shift+Space
    ed.handleKeyDown({
      key: "k",
      code: "KeyK",
      modifiers: { ctrl: true, shift: false, alt: false, meta: false },
    });
    ed.handleKeyDown({
      key: "i",
      code: "KeyI",
      modifiers: { ctrl: true, shift: false, alt: false, meta: false },
    });
    await vi.waitFor(() => {
      expect(ed.hover!.getState().visible).toBe(true);
    });
    ed.hover!.hide();

    ed.handleKeyDown({
      key: " ",
      code: "Space",
      modifiers: { ctrl: true, shift: true, alt: false, meta: false },
    });
    await vi.waitFor(() => {
      expect(ed.signatureHelp!.getState().visible).toBe(true);
    });
    ed.signatureHelp!.hide();

    // Find bar: toggle-replace, whole-word, regex (+ invalid regex error), in-selection, preserve-case, next/prev, replace one, Shift+Enter, Ctrl+Alt+Enter, close
    ed.setSelection(new Range(1, 1, 1, 10));
    ed.find!.open("alpha", false);
    const findEl = host.findByAttr("data-four-editor-widget", "find")!;
    const findInput = findEl.findByAttr("data-four-editor-find", "input")!;
    const replaceInput = findEl.findByAttr(
      "data-four-editor-find",
      "replace-input",
    )!;

    findEl
      .findByAttr("data-four-editor-find", "toggle-replace")!
      .dispatchEvent("click");
    expect(ed.find!.getState().isReplaceRevealed).toBe(true);
    findEl
      .findByAttr("data-four-editor-find", "whole-word")!
      .dispatchEvent("click");
    findEl
      .findByAttr("data-four-editor-find", "preserve-case")!
      .dispatchEvent("click");
    findEl
      .findByAttr("data-four-editor-find", "in-selection")!
      .dispatchEvent("click");
    expect(ed.find!.getState().searchScope).not.toBeNull();
    findEl
      .findByAttr("data-four-editor-find", "in-selection")!
      .dispatchEvent("click");
    expect(ed.find!.getState().searchScope).toBeNull();

    findEl.findByAttr("data-four-editor-find", "regex")!.dispatchEvent("click");
    findInput.value = "[invalid";
    findInput.dispatchEvent("input");
    const errEl = findEl.findByAttr("data-four-editor-find", "error")!;
    expect(errEl.style.display).toBe("block");

    findEl.findByAttr("data-four-editor-find", "regex")!.dispatchEvent("click");
    findInput.value = "alpha";
    findInput.dispatchEvent("input");
    findEl.findByAttr("data-four-editor-find", "next")!.dispatchEvent("click");
    findEl.findByAttr("data-four-editor-find", "prev")!.dispatchEvent("click");
    findInput.dispatchEvent("keydown", {
      key: "Enter",
      shiftKey: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    findInput.dispatchEvent("keydown", {
      key: "Enter",
      shiftKey: true,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    replaceInput.value = "ALPHA";
    replaceInput.dispatchEvent("input");
    findEl
      .findByAttr("data-four-editor-find", "replace")!
      .dispatchEvent("click");
    replaceInput.dispatchEvent("keydown", {
      key: "Enter",
      ctrlKey: true,
      altKey: true,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    replaceInput.dispatchEvent("keydown", {
      key: "Escape",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(ed.find!.getState().isRevealed).toBe(false);

    // Command palette: ArrowDown, ArrowUp, click item, Escape
    ed.commandPalette.open();
    const palEl = host.findByAttr(
      "data-four-editor-widget",
      "command-palette",
    )!;
    const palInput = palEl.findByAttr("data-four-editor-palette", "input")!;
    palInput.dispatchEvent("keydown", {
      key: "ArrowDown",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    palInput.dispatchEvent("keydown", {
      key: "ArrowUp",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    palInput.dispatchEvent("keydown", {
      key: "Escape",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(ed.commandPalette.getState().visible).toBe(false);

    ed.commandPalette.open("Find");
    const palRow = palEl.findAllByAttr("role", "option")[0];
    palRow.dispatchEvent("mousedown", { preventDefault: vi.fn() });
    await vi.waitFor(() => {
      expect(ed.commandPalette.getState().visible).toBe(false);
    });
    ed.find!.close();

    // Peek via Shift+F12 (references), prev/next buttons, Up/Down/Enter, dblclick, close
    ed.handleKeyDown({
      key: "F12",
      code: "F12",
      modifiers: { ctrl: false, shift: true, alt: false, meta: false },
    });
    await vi.waitFor(() => {
      expect(ed.peek!.getState().visible).toBe(true);
    });
    const peekEl = host.findByAttr("data-four-editor-widget", "peek")!;
    peekEl.findByAttr("data-four-editor-peek", "next")!.dispatchEvent("click");
    peekEl.findByAttr("data-four-editor-peek", "prev")!.dispatchEvent("click");
    ed.handleKeyDown({
      key: "ArrowDown",
      code: "ArrowDown",
      modifiers: noMods,
    });
    ed.handleKeyDown({ key: "ArrowUp", code: "ArrowUp", modifiers: noMods });
    peekEl.findAllByAttr("role", "option")[0].dispatchEvent("dblclick");
    expect(ed.peek!.getState().visible).toBe(false);

    await ed.peek!.peekDefinition(new Position(1, 1));
    ed.handleKeyDown({ key: "Enter", code: "Enter", modifiers: noMods });
    expect(ed.peek!.getState().visible).toBe(false);

    await ed.peek!.peekDefinition(new Position(1, 1));
    peekEl.findByAttr("data-four-editor-peek", "close")!.dispatchEvent("click");
    expect(ed.peek!.getState().visible).toBe(false);

    // Context menu via Shift+F10, Up/Down/Enter, mouseenter, Escape
    ed.handleKeyDown({
      key: "F10",
      code: "F10",
      modifiers: { ctrl: false, shift: true, alt: false, meta: false },
    });
    expect(ed.contextMenu.getState().visible).toBe(true);
    ed.handleKeyDown({
      key: "ArrowDown",
      code: "ArrowDown",
      modifiers: noMods,
    });
    ed.handleKeyDown({ key: "ArrowUp", code: "ArrowUp", modifiers: noMods });
    const menuEl = host.findByAttr("data-four-editor-widget", "context-menu")!;
    menuEl.findAllByAttr("role", "menuitem")[1].dispatchEvent("mouseenter");
    ed.handleKeyDown({ key: "Escape", code: "Escape", modifiers: noMods });
    expect(ed.contextMenu.getState().visible).toBe(false);

    ed.handleContextMenu(20, 20);
    ed.handleKeyDown({ key: "Enter", code: "Enter", modifiers: noMods });
    await vi.waitFor(() => {
      expect(ed.contextMenu.getState().visible).toBe(false);
    });

    // Code actions via Ctrl+. + Up/Down/Enter
    ed.handleKeyDown({
      key: ".",
      code: "Period",
      modifiers: { ctrl: true, shift: false, alt: false, meta: false },
    });
    await vi.waitFor(() => {
      expect(ed.codeActions!.getState().visible).toBe(true);
    });
    ed.handleKeyDown({
      key: "ArrowDown",
      code: "ArrowDown",
      modifiers: noMods,
    });
    ed.handleKeyDown({ key: "ArrowUp", code: "ArrowUp", modifiers: noMods });
    ed.handleKeyDown({ key: "Enter", code: "Enter", modifiers: noMods });
    await vi.waitFor(() => {
      expect(ed.codeActions!.getState().visible).toBe(false);
    });

    // Rename Escape cancel
    await ed.rename!.startRename(new Position(1, 2));
    const renInput = host.findByAttr("data-four-editor-rename", "input")!;
    renInput.dispatchEvent("keydown", {
      key: "Escape",
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(ed.rename!.getState().visible).toBe(false);

    // DOM bridge: keyup, input, composition, copy, cut, mousedown/move/up/mouseleave
    inputEl.dispatchEvent("keyup", { key: "a", code: "KeyA" });
    inputEl.value = "Z";
    inputEl.dispatchEvent("input");
    inputEl.dispatchEvent("compositionstart");
    inputEl.dispatchEvent("compositionupdate", { data: "ni" });
    inputEl.dispatchEvent("compositionend", { data: "你" });

    let copied = "";
    inputEl.dispatchEvent("copy", {
      clipboardData: {
        setData: (_fmt: string, data: string) => {
          copied = data;
        },
      },
      preventDefault: vi.fn(),
    });
    expect(copied.length).toBeGreaterThan(0);

    let cutText = "";
    inputEl.dispatchEvent("cut", {
      clipboardData: {
        setData: (_fmt: string, data: string) => {
          cutText = data;
        },
      },
      preventDefault: vi.fn(),
    });
    expect(cutText.length).toBeGreaterThan(0);
    await Promise.resolve();

    rootEl.dispatchEvent("mousedown", { clientX: 80, clientY: 30, button: 0 });
    rootEl.dispatchEvent("mousemove", { clientX: 110, clientY: 30, button: 0 });
    rootEl.dispatchEvent("mouseup", { clientX: 110, clientY: 30, button: 0 });
    rootEl.dispatchEvent("mousemove", { clientX: 90, clientY: 35, button: 0 });
    contentEl.dispatchEvent("mouseleave");

    // External overlay widget bottom-right & top-center
    const owBottom = doc.createElement("div");
    const owCenter = doc.createElement("div");
    ed.addOverlayWidget({
      getId: () => "ow-br",
      getDomNode: () => owBottom,
      getPosition: () => ({
        preference: OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER,
      }),
    });
    ed.addOverlayWidget({
      getId: () => "ow-tc",
      getDomNode: () => owCenter,
      getPosition: () => ({
        preference: OverlayWidgetPositionPreference.TOP_CENTER,
      }),
    });
    expect(owBottom.style.bottom).toBe("4px");
    expect(owCenter.style.left).toBe("50%");

    ed.dispose();
    model.dispose();
  });
});
