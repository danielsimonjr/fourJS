import { describe, expect, it } from "vitest";
import {
  Button,
  effectiveTransitionDuration,
  installAccessibilityMirror,
  onReducedMotionChange,
  prefersReducedMotion,
  type DocumentLike,
  type ElementLike,
  type ElementStyleLike,
} from "../src/index.js";
import { renderMarkdownToElement } from "../src/editor/widgets/dom-markdown.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../src/editor/view/dom-renderer.js";

class FakeA11yElement implements ElementLike {
  readonly tagName: string;
  readonly attrs = new Map<string, string>();
  readonly children: FakeA11yElement[] = [];
  parentNode: FakeA11yElement | null = null;
  id?: string;
  tabIndex?: number;
  disabled?: boolean;
  checked?: boolean;
  type?: string;
  style?: ElementStyleLike;

  constructor(tagName: string) {
    this.tagName = tagName;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  appendChild(node: ElementLike): unknown {
    const child = node as FakeA11yElement;
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(node: ElementLike): unknown {
    const idx = this.children.indexOf(node as FakeA11yElement);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      (node as FakeA11yElement).parentNode = null;
    }
    return node;
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
}

function fakeA11yDoc(
  matchesReducedMotion: boolean,
  viaDefaultView = true,
): DocumentLike {
  const body = new FakeA11yElement("body");
  const matchMedia = (q: string) => ({
    matches: q === "(prefers-reduced-motion: reduce)" && matchesReducedMotion,
  });
  return {
    createElement: (tag) => new FakeA11yElement(tag),
    body,
    getElementById: () => null,
    ...(viaDefaultView ? { defaultView: { matchMedia } } : { matchMedia }),
  };
}

class FakeDomElement implements EditorDOMElementLike {
  readonly tagName: string;
  className = "";
  textContent: string | null = null;
  readonly style: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly children: FakeDomElement[] = [];
  parent: FakeDomElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  appendChild(node: EditorDOMElementLike): EditorDOMElementLike {
    if (!(node instanceof FakeDomElement)) {
      throw new TypeError("Expected a test element.");
    }
    node.remove();
    node.parent = this;
    this.children.push(node);
    return node;
  }
  removeChild(node: EditorDOMElementLike): EditorDOMElementLike {
    if (!(node instanceof FakeDomElement) || node.parent !== this) {
      throw new Error("Expected a direct child.");
    }
    this.children.splice(this.children.indexOf(node), 1);
    node.parent = null;
    return node;
  }
  remove(): void {
    this.parent?.removeChild(this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  focus(): void {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  }
}

function fakeEditorDoc(): EditorDOMDocumentLike {
  return {
    createElement: (tag: string) => new FakeDomElement(tag),
  };
}

function collectText(el: FakeDomElement): string {
  if (el.children.length === 0) return el.textContent ?? "";
  return el.children.map(collectText).join("");
}

describe("@fourjs/ui reduced-motion media query & helpers", () => {
  it("auto-detects prefers-reduced-motion via matchMedia, notifies subscribers, and clamps transition duration", () => {
    const button = new Button({ label: "Run" });
    const changes: boolean[] = [];
    const unsub = onReducedMotionChange((v) => changes.push(v));
    try {
      expect(prefersReducedMotion()).toBe(false);
      expect(effectiveTransitionDuration(0.25)).toBe(0.25);
      expect(effectiveTransitionDuration(-1)).toBe(0);
      expect(effectiveTransitionDuration(Number.NaN)).toBe(0);

      // DefaultView matchMedia auto-detection
      const m1 = installAccessibilityMirror(button, {
        document: fakeA11yDoc(true, true),
      });
      expect(m1.reducedMotion).toBe(true);
      expect(prefersReducedMotion()).toBe(true);
      expect(effectiveTransitionDuration(0.25)).toBe(0);
      expect(changes).toEqual([true]);

      // Second mirror (direct document.matchMedia) does not duplicate change notification
      const m2 = installAccessibilityMirror(button, {
        document: fakeA11yDoc(true, false),
      });
      expect(m2.reducedMotion).toBe(true);
      expect(changes).toEqual([true]);

      // Explicit false overrides media query
      const m3 = installAccessibilityMirror(button, {
        document: fakeA11yDoc(true, true),
        reducedMotion: false,
      });
      expect(m3.reducedMotion).toBe(false);
      m3.dispose();

      m1.dispose();
      expect(prefersReducedMotion()).toBe(true);
      m2.dispose();
      expect(prefersReducedMotion()).toBe(false);
      expect(changes).toEqual([true, false]);
    } finally {
      unsub();
      button.dispose();
    }
  });
});

describe("@fourjs/ui/editor safe GFM table, list, and italic markdown rendering", () => {
  it("renders aligned GFM pipe tables, bullet/ordered lists, and italic spans without innerHTML", () => {
    const doc = fakeEditorDoc();
    const root = new FakeDomElement("div");
    const md = [
      "### API Table",
      "",
      "| Name | Type | Default |",
      "| :--- | :---: | ---: |",
      "| `roughness` | *number* | **1.0** |",
      "| `a\\|b` | [docs](https://example.com) | <script>x</script> |",
      "",
      "- First *item*",
      "- Second `code`",
      "",
      "1. Step one",
      "2. Step two",
    ].join("\n");

    renderMarkdownToElement(doc, root, [md]);
    const block = root.children[0];
    expect(block.className).toBe("four-editor-md-block");

    const table = block.children.find((c) => c.tagName === "table");
    expect(table).toBeDefined();
    expect(table?.className).toBe("four-editor-md-table");
    const thead = table!.children[0];
    const tbody = table!.children[1];
    expect(thead.tagName).toBe("thead");
    expect(tbody.tagName).toBe("tbody");

    const headers = thead.children[0].children;
    expect(headers.map((h) => collectText(h))).toEqual([
      "Name",
      "Type",
      "Default",
    ]);
    expect(headers.map((h) => h.style.textAlign)).toEqual([
      "left",
      "center",
      "right",
    ]);

    const row0 = tbody.children[0].children;
    expect(row0[0].children.some((c) => c.tagName === "code")).toBe(true);
    expect(row0[1].children.some((c) => c.tagName === "em")).toBe(true);
    expect(row0[2].children.some((c) => c.tagName === "strong")).toBe(true);

    const row1 = tbody.children[1].children;
    expect(collectText(row1[0])).toBe("a|b");
    expect(row1[1].children.some((c) => c.tagName === "a")).toBe(true);
    expect(collectText(row1[2])).toBe("<script>x</script>");
    expect(row1[2].children.some((c) => c.tagName === "script")).toBe(false);

    const ul = block.children.find((c) => c.tagName === "ul");
    expect(ul?.children).toHaveLength(2);
    expect(ul!.children[0].children.some((c) => c.tagName === "em")).toBe(true);

    const ol = block.children.find((c) => c.tagName === "ol");
    expect(ol?.children).toHaveLength(2);
    expect(collectText(ol!.children[1])).toBe("Step two");
  });

  it("treats malformed table headers without a delimiter row as ordinary paragraphs", () => {
    const doc = fakeEditorDoc();
    const root = new FakeDomElement("div");
    renderMarkdownToElement(doc, root, [
      "| just | pipes |\n| not a delimiter |",
    ]);
    const block = root.children[0];
    expect(block.children.some((c) => c.tagName === "table")).toBe(false);
    expect(block.children[0].tagName).toBe("p");
  });
});
