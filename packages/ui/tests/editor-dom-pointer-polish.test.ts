import { describe, expect, it } from "vitest";

import {
  CodeActionKind,
  LanguageRegistry,
  ModelRegistry,
  Position,
  Range,
  Uri,
  createEditor,
  type EditorDOMDocumentLike,
  type EditorDOMElementLike,
  type EditorDOMStyleLike,
} from "../src/editor/index.js";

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
  clientHeight = 300;
  scrollTop = 0;
  scrollLeft = 0;
  focused = false;

  readonly ownerDocument: FakeDOMDocument;
  parentElement: FakeDOMElement | null = null;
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
    if (fake.parentElement) fake.remove();
    fake.parentElement = this;
    this.#children.push(fake);
    return child;
  }

  removeChild(child: EditorDOMElementLike): unknown {
    const fake = child as FakeDOMElement;
    const idx = this.#children.indexOf(fake);
    if (idx >= 0) {
      this.#children.splice(idx, 1);
      fake.parentElement = null;
    }
    return child;
  }

  remove(): void {
    if (this.parentElement) this.parentElement.removeChild(this);
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    this.#listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    let prevented = false;
    const payload = {
      target: this,
      button: 0,
      ...event,
      get defaultPrevented(): boolean {
        return prevented;
      },
      preventDefault(): void {
        prevented = true;
      },
    };
    // Bubble from target up to root, then document.
    for (
      let node: FakeDOMElement | null = payload.target;
      node !== null;
      node = node.parentElement
    ) {
      const set = node.#listeners.get(type);
      if (set) {
        for (const fn of [...set]) fn(payload);
      }
    }
    this.ownerDocument.dispatch(type, payload);
  }

  focus(): void {
    this.focused = true;
  }

  blur(): void {
    this.focused = false;
  }

  getBoundingClientRect() {
    const top = parseFloat(String(this.style.top ?? "0")) || 0;
    const left = parseFloat(String(this.style.left ?? "0")) || 0;
    const width =
      parseFloat(String(this.style.width ?? "")) || this.clientWidth;
    const height =
      parseFloat(String(this.style.height ?? "")) || this.clientHeight;
    return { left, top, width, height };
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    for (let i = 0; i < this.#children.length; i++) {
      if (this.#children[i].contains(other)) return true;
    }
    return false;
  }

  queryAll(role: string): FakeDOMElement[] {
    const out: FakeDOMElement[] = [];
    const visit = (el: FakeDOMElement): void => {
      if (el.getAttribute("data-four-editor") === role) out.push(el);
      for (let i = 0; i < el.#children.length; i++) visit(el.#children[i]);
    };
    visit(this);
    return out;
  }

  query(role: string): FakeDOMElement | null {
    return this.queryAll(role)[0] ?? null;
  }
}

class FakeDOMDocument implements EditorDOMDocumentLike {
  readonly #listeners = new Map<string, Set<(event: unknown) => void>>();

  createElement(tag: string): FakeDOMElement {
    return new FakeDOMElement(tag, this);
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    this.#listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    const set = this.#listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) fn(event);
  }
}

function mountEditor(
  value: string,
  options: Record<string, unknown> = {},
  languages?: LanguageRegistry,
) {
  const doc = new FakeDOMDocument();
  const container = doc.createElement("div");
  container.clientWidth = 720;
  container.clientHeight = 300;
  const models = new ModelRegistry();
  const model = models.createModel(
    value,
    "typescript",
    Uri.parse("file:///polish.ts"),
  );
  const editor = createEditor(
    container,
    {
      model,
      width: 720,
      height: 300,
      ...options,
    },
    { languages },
  );
  const root = container.query("root")!;
  return { doc, container, root, model, models, editor };
}

describe("@fourjs/ui/editor secondary DOM pointer polish", () => {
  it("toggles folding when clicking a gutter fold chevron", () => {
    const code = [
      "function alpha() {",
      "  const a = 1;",
      "  const b = 2;",
      "  return a + b;",
      "}",
      "const done = true;",
    ].join("\n");
    const { root, editor } = mountEditor(code);
    try {
      const folds = root.queryAll("fold");
      const firstFold = folds.find(
        (el) => el.getAttribute("data-model-line") === "1",
      );
      expect(firstFold).toBeDefined();
      expect(firstFold!.getAttribute("data-fold-state")).toBe("expanded");
      expect(firstFold!.getAttribute("role")).toBe("button");

      firstFold!.dispatch("mousedown", { clientX: 40, clientY: 10, button: 0 });
      expect(editor.folding?.getFoldState(1)).toBe("collapsed");
      expect(firstFold!.getAttribute("data-fold-state")).toBe("collapsed");

      firstFold!.dispatch("mousedown", { clientX: 40, clientY: 10, button: 0 });
      expect(editor.folding?.getFoldState(1)).toBe("expanded");
      expect(firstFold!.getAttribute("data-fold-state")).toBe("expanded");

      // Clicking a non-foldable line's fold slot does not throw or fold.
      const plainFold = folds.find(
        (el) => el.getAttribute("data-model-line") === "2",
      );
      expect(plainFold?.getAttribute("data-fold-state")).toBe("none");
      expect(plainFold?.getAttribute("role")).toBeNull();
      plainFold!.dispatch("mousedown", { clientX: 40, clientY: 30, button: 0 });
      expect(editor.folding?.getFoldState(2)).toBe("none");
    } finally {
      editor.dispose();
    }
  });

  it("jumps to the header line when clicking a sticky scroll header", () => {
    const lines = ["function outer() {"];
    for (let i = 1; i <= 80; i++) {
      lines.push(`  const v${i} = ${i};`);
    }
    lines.push("}");
    const { root, editor } = mountEditor(lines.join("\n"), {
      stickyScroll: { enabled: true, maxLineCount: 4 },
    });
    try {
      editor.setScrollTop(500);
      editor.renderSnapshot();
      const stickyLines = root.queryAll("sticky-line");
      expect(stickyLines.length).toBeGreaterThan(0);
      expect(stickyLines[0].getAttribute("data-model-line")).toBe("1");

      stickyLines[0].dispatch("mousedown", {
        clientX: 100,
        clientY: 10,
        button: 0,
      });
      expect(editor.getScrollTop()).toBe(0);
      expect(editor.getPosition()?.lineNumber).toBe(1);
    } finally {
      editor.dispose();
    }
  });

  it("supports click and drag scrolling on minimap and custom vertical/horizontal scrollbars", () => {
    const lines: string[] = [];
    for (let i = 1; i <= 200; i++) {
      lines.push(`const line_${i} = "${"x".repeat(i === 1 ? 260 : 20)}";`);
    }
    const { doc, root, editor } = mountEditor(lines.join("\n"), {
      wordWrap: "off",
      minimap: { enabled: true },
    });
    try {
      // 1. Minimap click + drag
      const minimap = root.query("minimap")!;
      expect(minimap.style.display).not.toBe("none");
      minimap.dispatch("mousedown", { clientX: 650, clientY: 120, button: 0 });
      const afterMinimapClick = editor.getScrollTop();
      expect(afterMinimapClick).toBeGreaterThan(0);

      minimap.dispatch("mousemove", { clientX: 650, clientY: 220, button: 0 });
      const afterMinimapDrag = editor.getScrollTop();
      expect(afterMinimapDrag).toBeGreaterThan(afterMinimapClick);

      doc.dispatch("mouseup", { clientX: 650, clientY: 220, button: 0 });
      minimap.dispatch("mousemove", { clientX: 650, clientY: 20, button: 0 });
      expect(editor.getScrollTop()).toBe(afterMinimapDrag);

      // 1b. Minimap slider thumb drag preserves grab offset smoothly
      const slider = root.query("minimap-slider")!;
      const beforeThumbDrag = editor.getScrollTop();
      const sliderTop = parseFloat(String(slider.style.top ?? "0")) || 0;
      slider.dispatch("mousedown", {
        clientX: 650,
        clientY: sliderTop + 5,
        button: 0,
      });
      expect(editor.getScrollTop()).toBe(beforeThumbDrag);
      doc.dispatch("mousemove", {
        clientX: 650,
        clientY: sliderTop + 35,
        button: 0,
      });
      expect(editor.getScrollTop()).toBeGreaterThan(beforeThumbDrag);
      doc.dispatch("mouseup", {
        clientX: 650,
        clientY: sliderTop + 35,
        button: 0,
      });

      // 2. Vertical scrollbar track click and thumb drag
      editor.setScrollTop(0);
      editor.renderSnapshot();
      const vBar = root.query("v-scrollbar")!;
      const vThumb = root.query("v-scrollbar-thumb")!;
      expect(vBar.style.display).not.toBe("none");
      vBar.dispatch("mousedown", { clientX: 715, clientY: 180, button: 0 });
      expect(editor.getScrollTop()).toBeGreaterThan(0);
      doc.dispatch("mouseup", { clientX: 715, clientY: 180, button: 0 });

      editor.setScrollTop(0);
      vThumb.dispatch("mousedown", { clientX: 715, clientY: 10, button: 0 });
      doc.dispatch("mousemove", { clientX: 715, clientY: 150, button: 0 });
      const afterVDrag = editor.getScrollTop();
      expect(afterVDrag).toBeGreaterThan(500);
      doc.dispatch("mouseup", { clientX: 715, clientY: 150, button: 0 });
      doc.dispatch("mousemove", { clientX: 715, clientY: 10, button: 0 });
      expect(editor.getScrollTop()).toBe(afterVDrag);

      // 3. Horizontal scrollbar track click and thumb drag
      const hBar = root.query("h-scrollbar")!;
      const hThumb = root.query("h-scrollbar-thumb")!;
      expect(hBar.style.display).not.toBe("none");
      hBar.dispatch("mousedown", { clientX: 300, clientY: 295, button: 0 });
      expect(editor.getScrollLeft()).toBeGreaterThan(0);
      doc.dispatch("mouseup", { clientX: 300, clientY: 295, button: 0 });

      editor.setScrollLeft(0);
      hThumb.dispatch("mousedown", { clientX: 80, clientY: 295, button: 0 });
      doc.dispatch("mousemove", { clientX: 280, clientY: 295, button: 0 });
      const afterHDrag = editor.getScrollLeft();
      expect(afterHDrag).toBeGreaterThan(100);
      doc.dispatch("mouseup", { clientX: 280, clientY: 295, button: 0 });
      doc.dispatch("mousemove", { clientX: 80, clientY: 295, button: 0 });
      expect(editor.getScrollLeft()).toBe(afterHDrag);
    } finally {
      editor.dispose();
    }
  });

  it("hides custom scrollbars when content fits inside the viewport", () => {
    const { root, editor } = mountEditor("short\n", {
      wordWrap: "off",
      scrollBeyondLastLine: false,
    });
    try {
      expect(root.query("v-scrollbar")!.style.display).toBe("none");
      expect(root.query("h-scrollbar")!.style.display).toBe("none");
    } finally {
      editor.dispose();
    }
  });

  it("renders an inline clickable lightbulb glyph when code actions are available and opens the quick-fix menu on click", async () => {
    const languages = new LanguageRegistry();
    languages.registerCodeActionProvider("typescript", {
      provideCodeActions() {
        return {
          actions: [
            {
              title: "Rename to fixedName",
              kind: CodeActionKind.QuickFix,
              isPreferred: true,
            },
          ],
        };
      },
    });
    const { root, editor } = mountEditor(
      "const brokenName = 1;\n",
      {},
      languages,
    );
    try {
      const lightbulb = root.query("lightbulb")!;
      expect(lightbulb).not.toBeNull();
      expect(lightbulb.style.display).toBe("none");

      await editor.codeActions!.refresh(new Range(1, 1, 1, 5));
      expect(editor.codeActions!.getState().lightbulbVisible).toBe(true);
      expect(lightbulb.style.display).not.toBe("none");
      expect(lightbulb.getAttribute("role")).toBe("button");

      lightbulb.dispatch("mousedown", { clientX: 8, clientY: 10, button: 0 });
      expect(editor.codeActions!.getState().visible).toBe(true);
      expect(editor.getPosition()).toEqual(new Position(1, 1));
    } finally {
      editor.dispose();
    }
  });
});
