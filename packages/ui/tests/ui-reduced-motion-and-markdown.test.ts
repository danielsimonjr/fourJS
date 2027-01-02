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

describe("live reduced-motion preferences", () => {
  it("updates an implicit mirror and unregisters its listener on disposal", () => {
    const button = new Button({ label: "Run" });
    const changes: boolean[] = [];
    const listeners = new Set<(event: { matches: boolean }) => void>();
    let matches = false;
    const query = {
      get matches() {
        return matches;
      },
      addEventListener(
        _type: string,
        listener: (event: { matches: boolean }) => void,
      ) {
        listeners.add(listener);
      },
      removeEventListener(
        _type: string,
        listener: (event: { matches: boolean }) => void,
      ) {
        listeners.delete(listener);
      },
    };
    const update = (next: boolean): void => {
      matches = next;
      for (const listener of listeners) listener({ matches });
    };
    const document: DocumentLike = {
      ...fakeA11yDoc(false),
      defaultView: {
        matchMedia: (value) =>
          value === "(prefers-reduced-motion: reduce)"
            ? query
            : { matches: false },
      },
    };
    const unsubscribe = onReducedMotionChange((value) => changes.push(value));
    const mirror = installAccessibilityMirror(button, { document });
    const explicit = installAccessibilityMirror(button, {
      document,
      reducedMotion: false,
    });
    try {
      expect(listeners.size).toBe(1);
      expect(mirror.reducedMotion).toBe(false);
      update(true);
      expect(mirror.reducedMotion).toBe(true);
      expect(
        (mirror.root as FakeA11yElement).attrs.get("data-reduced-motion"),
      ).toBe("true");
      expect(explicit.reducedMotion).toBe(false);
      update(false);
      expect(
        (mirror.root as FakeA11yElement).attrs.has("data-reduced-motion"),
      ).toBe(false);
      expect(changes).toEqual([true, false]);
      const alwaysReduced = installAccessibilityMirror(button, {
        document,
        reducedMotion: true,
      });
      try {
        update(true);
        update(false);
        expect(alwaysReduced.reducedMotion).toBe(true);
        expect(prefersReducedMotion()).toBe(true);
      } finally {
        alwaysReduced.dispose();
      }
      mirror.dispose();
      expect(listeners.size).toBe(0);
      update(true);
      expect(prefersReducedMotion()).toBe(false);
      expect(changes).toEqual([true, false, true, false]);
    } finally {
      explicit.dispose();
      mirror.dispose();
      unsubscribe();
      button.dispose();
    }
  });

  it("keeps registrations and later subscribers working when one subscriber throws", () => {
    const button = new Button({ label: "Run" });
    const changes: boolean[] = [];
    const unsubscribeThrowing = onReducedMotionChange(() => {
      throw new Error("listener failure");
    });
    const unsubscribe = onReducedMotionChange((value) => changes.push(value));
    try {
      const mirror = installAccessibilityMirror(button, {
        document: fakeA11yDoc(true),
      });
      expect(prefersReducedMotion()).toBe(true);
      mirror.dispose();
      expect(prefersReducedMotion()).toBe(false);
      expect(changes).toEqual([true, false]);
      const next = installAccessibilityMirror(button, {
        document: fakeA11yDoc(false),
      });
      expect(next.reducedMotion).toBe(false);
      next.dispose();
    } finally {
      unsubscribeThrowing();
      unsubscribe();
      button.dispose();
    }
  });
});

function matchingElements(
  element: FakeDomElement,
  tag: string,
): FakeDomElement[] {
  return [
    ...(element.tagName === tag ? [element] : []),
    ...element.children.flatMap((child) => matchingElements(child, tag)),
  ];
}

describe("Markdown block and inline rendering", () => {
  it("requires a delimiter per header and renders body rows at the header width", () => {
    const root = new FakeDomElement("div");
    renderMarkdownToElement(fakeEditorDoc(), root, [
      "| A | B |\n| --- |",
      "| A | B |\n| --- | --- |\n| short |\n| first | second | extra |",
    ]);
    expect(matchingElements(root.children[0], "table")).toHaveLength(0);
    const [table] = matchingElements(root.children[1], "table");
    expect(
      table.children[1].children.map((row) => row.children.map(collectText)),
    ).toEqual([
      ["short", ""],
      ["first", "second"],
    ]);
  });

  const fence = String.fromCharCode(96).repeat(3);
  it.each([
    "- item | text",
    "# heading | text",
    fence + "lang | info\ncode\n" + fence,
  ])("ends a table before %s", (block) => {
    const root = new FakeDomElement("div");
    renderMarkdownToElement(fakeEditorDoc(), root, [
      "| A | B |\n| --- | --- |\n| 1 | 2 |\n" + block,
    ]);
    const [table] = matchingElements(root, "table");
    expect(table.children[1].children).toHaveLength(1);
    expect(root.children[0].children).toHaveLength(2);
  });

  it("limits padded table cells and preserves the remaining rows as text", () => {
    const root = new FakeDomElement("div");
    const width = 128;
    const heading = "|" + " col |".repeat(width);
    const delimiter = "|" + " --- |".repeat(width);
    const rows = Array.from(
      { length: 100 },
      (_, index) => "| row " + String(index) + " |",
    );
    renderMarkdownToElement(fakeEditorDoc(), root, [
      [heading, delimiter, ...rows].join("\n"),
    ]);
    const [table] = matchingElements(root, "table");
    expect(matchingElements(table, "td").length).toBeLessThanOrEqual(
      4096 - width,
    );
    expect(matchingElements(root, "p").map(collectText).join("\n")).toContain(
      "row 99",
    );
  });

  it("keeps mixed child lists and each ordered list's start", () => {
    const root = new FakeDomElement("div");
    renderMarkdownToElement(fakeEditorDoc(), root, [
      "3. parent\n   - child\n     5. grandchild\n   8. sibling list\n4. next",
    ]);
    const [ordered, grandchild, sibling] = matchingElements(root, "ol");
    const [child] = matchingElements(root, "ul");
    expect(ordered.getAttribute("start")).toBe("3");
    expect(ordered.children).toHaveLength(2);
    expect(ordered.children[0].children).toContain(child);
    expect(child.children[0].children).toContain(grandchild);
    expect(grandchild.getAttribute("start")).toBe("5");
    expect(sibling.getAttribute("start")).toBe("8");
    expect(ordered.children[0].children).toContain(sibling);
  });

  it("renders entries past the nesting limit as text", () => {
    const root = new FakeDomElement("div");
    const lines = Array.from(
      { length: 20 },
      (_, depth) => "  ".repeat(depth) + "- level " + String(depth),
    );
    renderMarkdownToElement(fakeEditorDoc(), root, [lines.join("\n")]);
    const lists = matchingElements(root, "ul");
    expect(lists.length).toBeGreaterThan(1);
    expect(lists.length).toBeLessThan(20);
    expect(collectText(root)).toContain("level 19");
  });

  it.each([
    ["[", 40000],
    ["[a](", 20000],
    ["**", 20000],
    ["[a", 20000],
    ["**a", 14000],
  ] as const)("bounds processor time for repeated %s", (fragment, count) => {
    const root = new FakeDomElement("div");
    const document = fakeEditorDoc();
    const text = "Example " + fragment.repeat(count);
    const start = process.cpuUsage();
    renderMarkdownToElement(document, root, [text]);
    const used = process.cpuUsage(start);
    expect(used.user + used.system).toBeLessThan(400_000);
    expect(collectText(root)).toContain("Example");
  });

  it("uses text for unsupported links in paragraphs, table cells, and child lists", () => {
    const root = new FakeDomElement("div");
    const control = String.fromCharCode(1);
    for (const href of [
      control + "javascript:",
      " javascript:",
      "\tjavascript:",
      "java" + control + "script:",
      "x:https://a.b",
      "javascript:https://a.b",
    ]) {
      const link = "[label](" + href + ")";
      renderMarkdownToElement(fakeEditorDoc(), root, [
        link,
        "| Link |\n| --- |\n| " + link + " |",
        "- parent\n  - " + link,
        "[docs](https://example.com)",
      ]);
      for (const block of root.children.slice(0, 3)) {
        expect(matchingElements(block, "a")).toHaveLength(0);
        expect(collectText(block)).toContain("label");
      }
      const [allowed] = matchingElements(root.children[3], "a");

      expect(allowed.getAttribute("href")).toBe("https://example.com");
      expect(allowed.getAttribute("rel")).toBe("noopener noreferrer");
      expect(allowed.getAttribute("target")).toBe("_blank");
    }
  });
});
