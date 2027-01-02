/**
 * §75's hidden DOM accessibility mirror (A-13 remainder): the opt-in
 * installer, the duck-typed DocumentLike, and the push of label / role /
 * disabled / slider values into a visually-hidden tree.
 *
 * No real DOM — the document is a tiny fake that implements the three
 * members the installer names (`createElement`, `body`, `getElementById`).
 */

import { afterEach, describe, expect, it } from "vitest";
import { SceneKeyEvent } from "@fourjs/input";

import {
  accessibilityElementId,
  installAccessibilityMirror,
  prefersReducedMotion,
  type DocumentLike,
  type ElementLike,
} from "../src/accessibility.js";
import { Button } from "../src/button.js";
import {
  AccordionSection,
  CommandPalette,
  TimelineWidget,
} from "../src/editor-workspace-widgets.js";
import { Checkbox, Toggle } from "../src/checkable.js";
import { BreadcrumbBar, MenuBar, StatusBar } from "../src/chrome-widgets.js";
import { ColorRampEditor } from "../src/curve-and-layout-widgets.js";
import { Panel } from "../src/panel.js";
import { AssetGrid, ToastHost, Toolbar } from "../src/studio-widgets.js";
import {
  ColorPicker,
  NumberInput,
  TreeView,
} from "../src/inspector-widgets.js";
import { ProgressIndicator } from "../src/progress.js";
import { RadioButton } from "../src/radio.js";
import { Tabs } from "../src/selection.js";
import { Slider } from "../src/slider.js";
import { UIWidget } from "../src/widget.js";
import {
  ContextMenu,
  DockTabs,
  PropertyGrid,
} from "../src/workbench-widgets.js";

class FakeElement implements ElementLike {
  readonly tagName: string;
  id = "";
  tabIndex = 0;
  disabled = false;
  checked = false;
  type = "";
  textContent = "";
  style: {
    position?: string;
    width?: string;
    height?: string;
    padding?: string;
    margin?: string;
    overflow?: string;
    clip?: string;
    clipPath?: string;
    whiteSpace?: string;
    border?: string;
    fontSize?: string;
  } = { fontSize: "" };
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
    if (child.id !== "") this.#document.register(child);
    return child;
  }

  removeChild(child: FakeElement): FakeElement {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
    this.#document.unregisterTree(this);
  }
}

class FakeDocument implements DocumentLike {
  readonly body: FakeElement;
  matchMediaResult: { matches: boolean } | null = null;
  defaultView: { matchMedia: (query: string) => { matches: boolean } } | null =
    null;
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

  matchMedia(): { matches: boolean } {
    if (this.matchMediaResult !== null) {
      return this.matchMediaResult;
    }
    return { matches: false };
  }

  register(element: FakeElement): void {
    if (element.id !== "") this.#byId.set(element.id, element);
  }

  unregisterTree(element: FakeElement): void {
    if (element.id !== "") this.#byId.delete(element.id);
    for (const child of element.children) {
      this.unregisterTree(child);
    }
  }
}

class TestWidget extends UIWidget {}

function projected(
  document: FakeDocument,
  widget: UIWidget,
): FakeElement | null {
  return document.getElementById(accessibilityElementId(widget));
}

function pressKey(widget: UIWidget, key: string, shift = false): void {
  widget.emit(
    "keydown",
    new SceneKeyEvent({
      type: "keydown",
      target: widget,
      key,
      code: key,
      modifiers: { alt: false, ctrl: false, meta: false, shift },
    }),
  );
}

describe("installAccessibilityMirror (§75)", () => {
  const installed: Array<{ dispose(): void }> = [];

  afterEach(() => {
    for (const mirror of installed) mirror.dispose();
    installed.length = 0;
  });

  function install(
    root: UIWidget | readonly UIWidget[],
    options: Parameters<typeof installAccessibilityMirror>[1] = {},
  ) {
    const document =
      (options.document as FakeDocument | undefined) ?? new FakeDocument();
    const mirror = installAccessibilityMirror(root, { ...options, document });
    installed.push(mirror);
    return { mirror, document };
  }

  it("mirrors dock tabs and moves the selected tab with the keyboard", () => {
    const tabs = new DockTabs({
      tabs: [
        { id: "scene", label: "Scene" },
        { id: "assets", label: "Assets" },
      ],
    });
    const { document } = install(tabs);
    const element = projected(document, tabs)!;
    expect(element.children.map((item) => item.getAttribute("role"))).toEqual([
      "tab",
      "tab",
    ]);
    const [scene, assets] = element.children;
    expect(scene.getAttribute("aria-label")).toBe("Scene");
    expect(scene.getAttribute("aria-selected")).toBe("true");
    pressKey(tabs, "ArrowRight");
    expect(scene.getAttribute("aria-selected")).toBe("false");
    expect(assets.getAttribute("aria-selected")).toBe("true");
    expect(element.getAttribute("aria-activedescendant")).toBe(assets.id);
    tabs.moveTab("assets", 0);
    expect(element.children).toEqual([assets, scene]);
  });

  it("mirrors the open menu level with active, disabled and checked states", () => {
    const menu = new ContextMenu({
      items: [
        { id: "copy", label: "Copy", type: "action" },
        { id: "paste", label: "Paste", type: "action", disabled: true },
        { id: "line", label: "", type: "separator" },
        { id: "snap", label: "Snap", type: "checkbox", checked: false },
        { id: "local", label: "Local", type: "radio", checked: true },
        {
          id: "more",
          label: "More",
          type: "submenu",
          children: [{ id: "reset", label: "Reset", type: "action" }],
        },
      ],
    });
    const { document } = install(menu);
    expect(projected(document, menu)).toBeNull();
    menu.openAt(0, 0);
    const element = projected(document, menu)!;
    expect(element.children.map((item) => item.getAttribute("role"))).toEqual([
      "menuitem",
      "menuitem",
      "separator",
      "menuitemcheckbox",
      "menuitemradio",
      "menuitem",
    ]);
    const [copy, paste, , snap, local, more] = element.children;
    expect(element.getAttribute("aria-activedescendant")).toBe(copy.id);
    expect(paste.getAttribute("aria-disabled")).toBe("true");
    expect(local.getAttribute("aria-checked")).toBe("true");
    expect(snap.getAttribute("aria-checked")).toBe("false");
    pressKey(menu, "ArrowDown");
    expect(element.getAttribute("aria-activedescendant")).toBe(snap.id);
    pressKey(menu, "Enter");
    expect(snap.getAttribute("aria-checked")).toBe("true");
    expect(more.getAttribute("aria-haspopup")).toBe("menu");
    menu.openSubmenu("more");
    expect(
      element.children.map((item) => item.getAttribute("aria-label")),
    ).toEqual(["Reset"]);
    expect(element.getAttribute("aria-activedescendant")).toBe(
      element.children[0].id,
    );
    menu.close();
    expect(projected(document, menu)).toBeNull();
  });

  it("mirrors visible property rows and the current row after arrow navigation", () => {
    const grid = new PropertyGrid({
      properties: [
        { key: "x", label: "X", group: "Transform", type: "number", value: 1 },
        {
          key: "name",
          label: "Name",
          group: "General",
          type: "string",
          value: "Box",
        },
      ],
    });
    const { document } = install(grid);
    const element = projected(document, grid)!;
    expect(element.children.map((row) => row.getAttribute("role"))).toEqual([
      "row",
      "row",
    ]);
    const [x, name] = element.children;
    expect(x.getAttribute("aria-label")).toBe("X");
    expect(x.getAttribute("aria-selected")).toBe("true");
    pressKey(grid, "ArrowDown");
    expect(x.getAttribute("aria-selected")).toBe("false");
    expect(name.getAttribute("aria-selected")).toBe("true");
    expect(element.getAttribute("aria-activedescendant")).toBe(name.id);
    grid.setFilter("Transform");
    expect(element.children).toEqual([x]);
    expect(element.getAttribute("aria-activedescendant")).toBe(x.id);
    expect(x.children[0].getAttribute("role")).toBe("gridcell");
    expect(x.children[0].getAttribute("aria-label")).toBe("1");
    grid.setValue("x", 7);
    expect(x.children[0].getAttribute("aria-label")).toBe("7");
  });

  it("mirrors toolbar navigation, pressed buttons and disabled items", () => {
    const toolbar = new Toolbar({
      items: [
        { id: "move", label: "Move" },
        { id: "rotate", label: "Rotate", disabled: true },
        { id: "snap", label: "Snap", toggle: true },
      ],
    });
    const { document } = install(toolbar);
    const element = projected(document, toolbar)!;
    expect(element.children.map((item) => item.getAttribute("role"))).toEqual([
      "button",
      "button",
      "button",
    ]);
    const [move, rotate, snap] = element.children;
    expect(element.getAttribute("aria-activedescendant")).toBe(move.id);
    expect(move.getAttribute("aria-pressed")).toBeNull();
    expect(rotate.getAttribute("aria-disabled")).toBe("true");
    pressKey(toolbar, "ArrowRight");
    expect(element.getAttribute("aria-activedescendant")).toBe(snap.id);
    expect(snap.getAttribute("aria-pressed")).toBe("false");
    pressKey(toolbar, "Enter");
    expect(snap.getAttribute("aria-pressed")).toBe("true");
  });

  it("mirrors virtual asset rows and distinguishes focus from selection", () => {
    const grid = new AssetGrid({
      columns: 2,
      rowHeight: 10,
      viewportHeight: 10,
      multiSelect: true,
      items: Array.from({ length: 7 }, (_, i) => ({
        id: String(i),
        name: "Asset " + String(i),
        category: "model",
      })),
    });
    const { document } = install(grid);
    const element = projected(document, grid)!;
    expect(element.getAttribute("aria-rowcount")).toBe("4");
    expect(element.getAttribute("aria-colcount")).toBe("2");
    expect(element.getAttribute("aria-multiselectable")).toBe("true");
    expect(element.children).toHaveLength(2);
    pressKey(grid, "ArrowRight", true);
    pressKey(grid, "ArrowDown", true);
    const [first, second] = element.children;
    const [previous, selected] = first.children;
    expect(previous.getAttribute("aria-selected")).toBe("false");
    expect(selected.getAttribute("aria-selected")).toBe("true");
    expect(first.getAttribute("aria-rowindex")).toBe("2");
    expect(second.getAttribute("aria-rowindex")).toBe("3");
    expect(selected.getAttribute("role")).toBe("gridcell");
    expect(selected.getAttribute("aria-colindex")).toBe("2");
    expect(selected.getAttribute("aria-label")).toBe("Asset 3");
    pressKey(grid, "ArrowLeft");
    expect(element.getAttribute("aria-activedescendant")).toBe(previous.id);
    expect(previous.getAttribute("aria-selected")).toBe("false");
    expect(selected.getAttribute("aria-selected")).toBe("true");
    grid.setScrollTop(30);
    expect(element.children).toHaveLength(1);
    expect(element.children[0].getAttribute("aria-rowindex")).toBe("4");
    expect(element.getAttribute("aria-activedescendant")).toBeNull();
  });

  it("mirrors the selected ramp stop position as a slider value", () => {
    const ramp = new ColorRampEditor();
    const { document } = install(ramp);
    const element = projected(document, ramp)!;
    expect(element.getAttribute("aria-valuemin")).toBe("0");
    expect(element.getAttribute("aria-valuemax")).toBe("1");
    expect(element.getAttribute("aria-valuenow")).toBe("0");
    pressKey(ramp, "ArrowRight");
    expect(Number(element.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    ramp.selectStop("stop-1");
    expect(element.getAttribute("aria-valuenow")).toBe("1");
  });

  it("updates the status region with visible status text", () => {
    const bar = new StatusBar({
      items: [
        { id: "camera", text: "Camera offline" },
        { id: "hidden", text: "Hidden item", visible: false },
      ],
    });
    const { document } = install(bar);
    const element = projected(document, bar);
    expect(element?.getAttribute("role")).toBe("status");
    expect(element?.textContent).toBe("Camera offline");

    bar.updateItem("camera", { text: "Camera online" });
    expect(element?.textContent).toBe("Camera online");
    bar.clear();
    expect(element?.textContent).toBe("");
  });

  it("updates the notification region when visible toast messages change", () => {
    const host = new ToastHost();
    const { document } = install(host);
    const element = projected(document, host);
    expect(element?.getAttribute("role")).toBe("status");

    const saved = host.push({ message: "Scene saved", duration: 0 });
    expect(element?.textContent).toBe("Scene saved");
    host.push({ message: "Export finished", duration: 0 });
    expect(element?.textContent).toBe("Scene saved. Export finished");
    host.dismiss(saved);
    expect(element?.textContent).toBe("Export finished");
    host.clear();
    expect(element?.textContent).toBe("");
  });

  it("projects a button's label, role, disabled, and tabIndex", () => {
    const button = new Button({
      accessibility: { role: "button", label: "Start", tabIndex: 2 },
    });
    const { document, mirror } = install(button);
    const node = projected(document, button);
    expect(node).not.toBeNull();
    expect(node?.tagName).toBe("button");
    expect(node?.getAttribute("role")).toBe("button");
    expect(node?.getAttribute("aria-label")).toBe("Start");
    expect(node?.getAttribute("aria-disabled")).toBeNull();
    expect(node?.tabIndex).toBe(2);
    expect(node?.getAttribute("tabindex")).toBe("2");
    expect(mirror.elementFor(button)).toBe(node);
  });

  it("writes aria-disabled and disabled when the button is disabled", () => {
    const button = new Button({
      label: "Go",
      role: "button",
      disabled: true,
    });
    const { document } = install(button);
    const node = projected(document, button);
    expect(node?.getAttribute("aria-disabled")).toBe("true");
    expect(node?.disabled).toBe(true);
  });

  it("pushes a later disabled write without syncAll", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { document } = install(button);
    expect(
      projected(document, button)?.getAttribute("aria-disabled"),
    ).toBeNull();
    button.disabled = true;
    expect(projected(document, button)?.getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("projects slider aria-valuenow/min/max and updates on assignment", () => {
    const slider = new Slider({
      min: -20,
      max: 0,
      value: -9.81,
      accessibility: { role: "slider", label: "Gravity" },
    });
    const { document } = install(slider);
    const node = projected(document, slider);
    expect(node?.tagName).toBe("input");
    expect(node?.type).toBe("range");
    expect(node?.getAttribute("role")).toBe("slider");
    expect(node?.getAttribute("aria-label")).toBe("Gravity");
    expect(node?.getAttribute("aria-valuemin")).toBe("-20");
    expect(node?.getAttribute("aria-valuemax")).toBe("0");
    expect(node?.getAttribute("aria-valuenow")).toBe("-9.81");
    slider.value = -5;
    expect(projected(document, slider)?.getAttribute("aria-valuenow")).toBe(
      "-5",
    );
  });

  it("projects the value of a number input and a color picker", () => {
    const document = new FakeDocument();
    const input = new NumberInput({ value: 2, min: 0, step: 1, unit: "m" });
    const picker = new ColorPicker({ hex: "#ff0000" });
    const mirror = installAccessibilityMirror([input, picker], { document });
    const field = mirror.elementFor(input) as FakeElement;
    expect(field.attributes.get("aria-valuemin")).toBe("0");
    expect(field.attributes.has("aria-valuemax")).toBe(false);
    input.value = 3;
    expect(field.attributes.get("aria-valuenow")).toBe("3");
    expect(field.attributes.get("aria-valuetext")).toBe("3.00m");

    const color = mirror.elementFor(picker) as FakeElement;
    picker.setHsv(120, 1, 1, 0.5);
    expect(color.attributes.get("aria-valuenow")).toBe("120");
    expect(color.attributes.get("aria-valuetext")).toBe(
      "#00ff00, hue 120 degrees, saturation 100%, value 100%, opacity 50%",
    );
    mirror.dispose();
  });

  it("projects the visible rows of a tree and tracks the selected row", () => {
    const document = new FakeDocument();
    const tree = new TreeView({
      items: [
        { id: "a", label: "A", children: [{ id: "a1", label: "A1" }] },
        { id: "b", label: "B", disabled: true },
      ],
    });
    const mirror = installAccessibilityMirror(tree, { document });
    const element = mirror.elementFor(tree) as FakeElement;
    const rows = () =>
      element.children.map((row) => row.attributes.get("aria-label"));
    expect(rows()).toEqual(["A", "B"]);
    const [first, second] = element.children;
    expect(first.attributes.get("role")).toBe("treeitem");
    expect(first.attributes.get("aria-expanded")).toBe("false");
    expect(second.attributes.get("aria-disabled")).toBe("true");
    expect(second.attributes.has("aria-expanded")).toBe(false);

    tree.expand("a");
    tree.select("a1");
    expect(rows()).toEqual(["A", "A1", "B"]);
    expect(element.children[0]).toBe(first);
    expect(first.attributes.get("aria-expanded")).toBe("true");
    const child = element.children[1];
    expect(child.attributes.get("aria-level")).toBe("2");
    expect(child.attributes.get("aria-selected")).toBe("true");
    expect(element.attributes.get("aria-activedescendant")).toBe(child.id);

    tree.setItems([]);
    expect(element.children).toHaveLength(0);
    expect(element.attributes.has("aria-activedescendant")).toBe(false);
    mirror.dispose();
  });

  it("projects a progress indicator and drops valuennow when indeterminate", () => {
    const bar = new ProgressIndicator({
      min: 0,
      max: 10,
      value: 4,
      accessibility: { role: "progressbar", label: "Loading" },
    });
    const { document } = install(bar);
    const node = projected(document, bar);
    expect(node?.tagName).toBe("progress");
    expect(node?.getAttribute("aria-valuenow")).toBe("4");
    bar.indeterminate = true;
    expect(projected(document, bar)?.getAttribute("aria-valuenow")).toBeNull();
  });

  it("marks a disabled checkbox aria-disabled and mirrors checked", () => {
    const box = new Checkbox({
      accessibility: { role: "checkbox", label: "Mute" },
      checked: true,
      disabled: true,
    });
    const { document } = install(box);
    const node = projected(document, box);
    expect(node?.getAttribute("role")).toBe("checkbox");
    expect(node?.getAttribute("aria-label")).toBe("Mute");
    expect(node?.getAttribute("aria-disabled")).toBe("true");
    expect(node?.disabled).toBe(true);
    expect(node?.getAttribute("aria-checked")).toBe("true");
    expect(node?.checked).toBe(true);
    box.checked = false;
    expect(projected(document, box)?.getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("infers roles for the shipped controls when none were authored", () => {
    const root = new Panel();
    const button = new Button();
    const box = new Checkbox();
    const toggle = new Toggle();
    const radio = new RadioButton({ group: "g" });
    const slider = new Slider();
    const bar = new ProgressIndicator();
    root.add(button, box, toggle, radio, slider, bar);
    const { document } = install(root);
    expect(projected(document, button)?.getAttribute("role")).toBe("button");
    expect(projected(document, box)?.getAttribute("role")).toBe("checkbox");
    expect(projected(document, toggle)?.getAttribute("role")).toBe("switch");
    expect(projected(document, radio)?.getAttribute("role")).toBe("radio");
    expect(projected(document, slider)?.getAttribute("role")).toBe("slider");
    expect(projected(document, bar)?.getAttribute("role")).toBe("progressbar");
  });

  it("skips an unlabelled, unfocusable panel", () => {
    const panel = new Panel();
    const { mirror } = install(panel);
    expect(mirror.elementFor(panel)).toBeUndefined();
  });

  it("includes a labelled panel even when it is not focusable", () => {
    const panel = new Panel({ label: "Settings", role: "group" });
    const { document } = install(panel);
    const node = projected(document, panel);
    expect(node?.tagName).toBe("div");
    expect(node?.getAttribute("role")).toBe("group");
    expect(node?.getAttribute("aria-label")).toBe("Settings");
  });

  it("updates disclosure state and removes it when the control stops disclosing", () => {
    const button = new Button({
      accessibility: { role: "button", label: "Options", expanded: false },
    });
    const { document } = install(button);
    const element = projected(document, button);
    expect(element?.getAttribute("aria-expanded")).toBe("false");
    button.accessibility = { ...button.accessibility, expanded: true };
    expect(element?.getAttribute("aria-expanded")).toBe("true");
    button.accessibility = { role: "button", label: "Options" };
    expect(element?.getAttribute("aria-expanded")).toBeNull();
  });

  it("writes aria-description from the accessibility record", () => {
    const button = new Button({
      accessibility: {
        role: "button",
        label: "Start",
        description: "Begins the motor simulation",
      },
    });
    const { document } = install(button);
    expect(projected(document, button)?.getAttribute("aria-description")).toBe(
      "Begins the motor simulation",
    );
  });

  it("dispose removes the container and every projected node", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { document, mirror } = install(button);
    expect(document.body.children).toHaveLength(1);
    expect(projected(document, button)).not.toBeNull();
    mirror.dispose();
    expect(document.body.children).toHaveLength(0);
    expect(projected(document, button)).toBeNull();
    expect(document.getElementById("four-a11y-mirror")).toBeNull();
    mirror.dispose(); // idempotent
  });

  it("drops a widget from the tree when it is disposed", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { document } = install(button);
    expect(projected(document, button)).not.toBeNull();
    button.dispose();
    expect(projected(document, button)).toBeNull();
  });

  it("syncAll picks up a widget added after install", () => {
    const root = new Panel();
    const first = new Button({ label: "A", role: "button" });
    root.add(first);
    const { document, mirror } = install(root);
    const second = new Button({ label: "B", role: "button" });
    root.add(second);
    expect(projected(document, second)).toBeNull();
    mirror.syncAll();
    expect(projected(document, second)?.getAttribute("aria-label")).toBe("B");
  });

  it("prunes an invisible or enabled=false subtree", () => {
    const root = new Panel();
    const hidden = new Panel({ visible: false });
    const hiddenButton = new Button({ label: "Hidden", role: "button" });
    hidden.add(hiddenButton);
    const off = new Panel({ enabled: false });
    const offButton = new Button({ label: "Off", role: "button" });
    off.add(offButton);
    const live = new Button({ label: "Live", role: "button" });
    root.add(hidden, off, live);
    const { document } = install(root);
    expect(projected(document, hiddenButton)).toBeNull();
    expect(projected(document, offButton)).toBeNull();
    expect(projected(document, live)?.getAttribute("aria-label")).toBe("Live");
  });

  it("accepts a forest of roots", () => {
    const a = new Button({ label: "A", role: "button" });
    const b = new Button({ label: "B", role: "button" });
    const { document } = install([a, b]);
    expect(projected(document, a)?.getAttribute("aria-label")).toBe("A");
    expect(projected(document, b)?.getAttribute("aria-label")).toBe("B");
  });

  it("writes data-high-contrast when asked, and font-size from fontScale", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { highContrast: true, fontScale: 1.5 });
    const root = mirror.root as FakeElement;
    expect(root.getAttribute("data-high-contrast")).toBe("true");
    expect(root.style.fontSize).toBe("1.5em");
    expect(root.style.clip).toBe("rect(0, 0, 0, 0)");
    expect(root.style.position).toBe("absolute");
    expect(root.getAttribute("aria-hidden")).toBeNull();
    expect(mirror.highContrast).toBe(true);
    expect(mirror.fontScale).toBe(1.5);
  });

  it("consults matchMedia('(prefers-contrast: more)') when highContrast is omitted", () => {
    const document = new FakeDocument();
    document.matchMediaResult = { matches: true };
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { document });
    expect(mirror.highContrast).toBe(true);
    expect(
      (mirror.root as FakeElement).getAttribute("data-high-contrast"),
    ).toBe("true");
  });

  it("consults defaultView.matchMedia when the document has no matchMedia of its own", () => {
    const document = new FakeDocument();
    document.defaultView = {
      matchMedia: (query: string) => ({
        matches: query === "(prefers-contrast: more)",
      }),
    };
    // Hide the document-level method so the installer has to go through defaultView.
    (document as { matchMedia?: unknown }).matchMedia = undefined;
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { document });
    expect(mirror.highContrast).toBe(true);
  });

  it("does not set high contrast when the option is explicitly false", () => {
    const document = new FakeDocument();
    document.matchMediaResult = { matches: true };
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { document, highContrast: false });
    expect(mirror.highContrast).toBe(false);
    expect(
      (mirror.root as FakeElement).getAttribute("data-high-contrast"),
    ).toBeNull();
  });

  it("accepts reducedMotion and exposes prefersReducedMotion while installed", () => {
    expect(prefersReducedMotion()).toBe(false);
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { reducedMotion: true });
    expect(mirror.reducedMotion).toBe(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(
      (mirror.root as FakeElement).getAttribute("data-reduced-motion"),
    ).toBe("true");
    mirror.dispose();
    expect(prefersReducedMotion()).toBe(false);
  });

  it("pushes a later label / role write", () => {
    const widget = new TestWidget({ focusable: true });
    const { document } = install(widget);
    widget.label = "OK";
    widget.role = "button";
    const node = projected(document, widget);
    expect(node?.getAttribute("aria-label")).toBe("OK");
    expect(node?.getAttribute("role")).toBe("button");
  });

  it("uses globalThis.document when options.document is omitted", () => {
    const fake = new FakeDocument();
    const host = globalThis as { document?: DocumentLike };
    const previous = host.document;
    host.document = fake;
    try {
      const button = new Button({ label: "Go", role: "button" });
      const mirror = installAccessibilityMirror(button);
      installed.push(mirror);
      expect(fake.body.children).toHaveLength(1);
      expect(projected(fake, button)?.getAttribute("aria-label")).toBe("Go");
    } finally {
      if (previous === undefined) {
        delete host.document;
      } else {
        host.document = previous;
      }
    }
  });

  it("throws when no DocumentLike is available", () => {
    const host = globalThis as { document?: DocumentLike };
    const previous = host.document;
    delete host.document;
    try {
      expect(() =>
        installAccessibilityMirror(new Button({ label: "Go" })),
      ).toThrow(/DocumentLike/);
    } finally {
      if (previous !== undefined) host.document = previous;
    }
  });

  it("does not put aria-hidden on the container", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button);
    expect((mirror.root as FakeElement).getAttribute("aria-hidden")).toBeNull();
    expect((mirror.root as FakeElement).getAttribute("data-four-a11y")).toBe(
      "mirror",
    );
  });

  it("falls back to parentNode.removeChild when Element.remove is missing", () => {
    const document = new FakeDocument();
    const button = new Button({ label: "Go", role: "button" });
    const mirror = installAccessibilityMirror(button, { document });
    const root = mirror.root as FakeElement;
    // Simulate a DocumentLike that only implements removeChild.
    (root as { remove?: unknown }).remove = undefined;
    mirror.dispose();
    expect(document.body.children).toHaveLength(0);
  });

  it("sync is a no-op after dispose", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { document, mirror } = install(button);
    mirror.dispose();
    button.label = "Stop";
    expect(projected(document, button)).toBeNull();
    mirror.sync(button);
    mirror.syncAll();
    expect(document.body.children).toHaveLength(0);
  });

  it("drops a widget that loses its label and is not focusable", () => {
    const panel = new Panel({ label: "Tools", role: "group" });
    const { document } = install(panel);
    expect(projected(document, panel)).not.toBeNull();
    panel.label = undefined;
    panel.role = undefined;
    expect(projected(document, panel)).toBeNull();
  });

  it("infers a control role when the authored role is empty", () => {
    const button = new Button({ role: "" });
    const { document } = install(button);
    expect(projected(document, button)?.getAttribute("role")).toBe("button");
  });

  it("treats an empty label as unlabelled", () => {
    const widget = new TestWidget({ label: "", focusable: true });
    const { document } = install(widget);
    expect(projected(document, widget)?.getAttribute("aria-label")).toBeNull();
  });

  it("tolerates a document with no body", () => {
    const document = new FakeDocument();
    (document as { body: FakeElement | null }).body = null;
    const button = new Button({ label: "Go", role: "button" });
    const mirror = installAccessibilityMirror(button, { document });
    installed.push(mirror);
    expect(projected(document, button)?.getAttribute("aria-label")).toBe("Go");
    mirror.dispose();
  });

  it("projects a labelled generic widget as a div without a role", () => {
    const widget = new TestWidget({ label: "Nameless" });
    const { document } = install(widget);
    const node = projected(document, widget);
    expect(node?.tagName).toBe("div");
    expect(node?.getAttribute("role")).toBeNull();
    expect(node?.getAttribute("aria-label")).toBe("Nameless");
    expect(node?.tabIndex).toBe(-1);
  });

  it("drops a widget whose ancestor is disabled or hidden", () => {
    const root = new Panel();
    const button = new Button({ label: "Go", role: "button" });
    root.add(button);
    const { document } = install(root);
    expect(projected(document, button)).not.toBeNull();
    root.enabled = false;
    button.disabled = true;
    expect(projected(document, button)).toBeNull();
  });

  it("treats a document with no matchMedia as not high-contrast", () => {
    const document = new FakeDocument();
    (document as { matchMedia?: unknown }).matchMedia = undefined;
    document.defaultView = null;
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { document });
    expect(mirror.highContrast).toBe(false);
  });

  it("creates a style object when the host element has none", () => {
    const document = new FakeDocument();
    const original = document.createElement.bind(document);
    document.createElement = (tagName: string) => {
      const element = original(tagName);
      (element as { style?: unknown }).style = undefined;
      return element;
    };
    const button = new Button({ label: "Go", role: "button" });
    const { mirror } = install(button, { document, fontScale: 2 });
    expect(mirror.root.style?.fontSize).toBe("2em");
    expect(mirror.root.style?.clip).toBe("rect(0, 0, 0, 0)");
  });

  it("replacing accessibility pushes the new record", () => {
    const button = new Button({ label: "Go", role: "button" });
    const { document } = install(button);
    button.accessibility = {
      role: "button",
      label: "Stop",
      description: "Halts the motor",
      tabIndex: -1,
    };
    const node = projected(document, button);
    expect(node?.getAttribute("aria-label")).toBe("Stop");
    expect(node?.getAttribute("aria-description")).toBe("Halts the motor");
    expect(node?.tabIndex).toBe(-1);
  });
});

it("reports selected tabs separately from checked radios", () => {
  const document = new FakeDocument();
  const tabs = new Tabs({ contents: { a: new Panel(), b: new Panel() } });
  const mirror = installAccessibilityMirror(tabs, { document });
  const [a, b] = tabs.strip.buttons;
  expect(projected(document, a)?.getAttribute("aria-selected")).toBe("true");
  expect(projected(document, a)?.getAttribute("aria-checked")).toBeNull();
  tabs.activeTab = "b";
  expect(projected(document, a)?.getAttribute("aria-selected")).toBe("false");
  expect(projected(document, b)?.getAttribute("aria-selected")).toBe("true");
  mirror.dispose();
});

it("mirrors the timeline range, disclosure state and current command options", () => {
  const root = new Panel({});
  const timeline = new TimelineWidget({
    label: "Timeline",
    duration: 3,
    currentTime: 1,
  });
  const section = new AccordionSection({ title: "Details", expanded: false });
  const palette = new CommandPalette({
    label: "Commands",
    commands: [
      { id: "copy", label: "Copy" },
      { id: "paste", label: "Paste" },
    ],
  });
  root.add(timeline, section, palette);
  palette.show();
  const document = new FakeDocument();
  const mirror = installAccessibilityMirror(root, { document });
  try {
    const timelineNode = document.getElementById(
      accessibilityElementId(timeline),
    );
    const sectionNode = document.getElementById(
      accessibilityElementId(section),
    );
    const paletteNode = document.getElementById(
      accessibilityElementId(palette),
    );
    expect(timelineNode?.getAttribute("aria-valuemin")).toBe("0");
    expect(timelineNode?.getAttribute("aria-valuemax")).toBe("3");
    expect(timelineNode?.getAttribute("aria-valuenow")).toBe("1");
    timeline.setTime(2);
    expect(timelineNode?.getAttribute("aria-valuenow")).toBe("2");

    expect(sectionNode?.getAttribute("role")).toBe("button");
    expect(sectionNode?.getAttribute("aria-expanded")).toBe("false");
    section.expand();
    expect(sectionNode?.getAttribute("aria-expanded")).toBe("true");

    const options = () =>
      paletteNode?.children.filter(
        (child) => child.getAttribute("role") === "option",
      );
    expect(paletteNode?.getAttribute("role")).toBe("listbox");
    expect(
      options()?.map((option) => option.getAttribute("aria-label")),
    ).toEqual(["Copy", "Paste"]);
    expect(
      options()?.map((option) => option.getAttribute("aria-selected")),
    ).toEqual(["true", "false"]);
    palette.setQuery("paste");
    expect(
      options()?.map((option) => option.getAttribute("aria-label")),
    ).toEqual(["Paste"]);
    expect(options()?.[0]?.getAttribute("aria-selected")).toBe("true");
  } finally {
    mirror.dispose();
  }
});

it("mirrors menu disclosure, commands, and the active item", () => {
  const document = new FakeDocument();
  const menu = new MenuBar({
    menus: [
      {
        id: "file",
        label: "File",
        items: [
          { id: "new", label: "New" },
          { id: "line", label: "", separator: true },
          { id: "save", label: "Save", disabled: true },
        ],
      },
      { id: "help", label: "Help", disabled: true, items: [] },
    ],
  });
  const mirror = installAccessibilityMirror(menu, { document });
  try {
    const bar = projected(document, menu)!;
    const [file, help] = bar.children;
    const [trigger] = file.children;
    expect(trigger.textContent).toBe("File");
    expect(help.children[0].textContent).toBe("Help");
    expect(help.children[0].getAttribute("aria-disabled")).toBe("true");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(bar.getAttribute("aria-activedescendant")).toBe(trigger.id);
    expect(file.children).toHaveLength(1);

    expect(menu.openMenu("file")).toBe(true);
    const [, popup] = file.children;
    const [create, separator, save] = popup.children;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(popup.getAttribute("role")).toBe("menu");
    expect(popup.getAttribute("aria-labelledby")).toBe(trigger.id);
    expect(create.textContent).toBe("New");
    expect(separator.getAttribute("role")).toBe("separator");
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(bar.getAttribute("aria-activedescendant")).toBe(create.id);

    menu.setItemDisabled("file", "save", false);
    menu.setItemDisabled("file", "new", true);
    expect(save.getAttribute("aria-disabled")).toBeNull();
    expect(bar.getAttribute("aria-activedescendant")).toBe(save.id);

    menu.closeMenu();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(file.children).toEqual([trigger]);
    expect(bar.getAttribute("aria-activedescendant")).toBe(trigger.id);
    menu.disabled = true;
    expect(bar.getAttribute("aria-activedescendant")).toBeNull();
    menu.disabled = false;
    expect(bar.getAttribute("aria-activedescendant")).toBe(trigger.id);
    menu.setMenus([]);
    expect(bar.children).toHaveLength(0);
    expect(bar.getAttribute("aria-activedescendant")).toBeNull();
  } finally {
    mirror.dispose();
  }
});

it("mirrors only visible breadcrumbs and distinguishes focus from the current page", () => {
  const document = new FakeDocument();
  const crumbs = new BreadcrumbBar({
    maxVisible: 3,
    segments: [
      { id: "root", label: "Root" },
      { id: "folder", label: "Folder" },
      { id: "subfolder", label: "Subfolder" },
      { id: "leaf", label: "Leaf" },
    ],
  });
  const mirror = installAccessibilityMirror(crumbs, { document });
  try {
    const nav = projected(document, crumbs)!;
    const [group] = nav.children;
    const [list] = group.children;
    const [root, gap, leaf] = list.children.map((item) => item.children[0]);
    expect(nav.getAttribute("role")).toBe("navigation");
    expect(group.getAttribute("role")).toBe("group");
    expect([root.textContent, gap.textContent, leaf.textContent]).toEqual([
      "Root",
      "…",
      "Leaf",
    ]);
    expect(gap.getAttribute("role")).toBe("img");
    expect(gap.getAttribute("aria-label")).toBe("2 hidden segments");
    expect(leaf.getAttribute("aria-current")).toBe("page");
    expect(group.getAttribute("aria-activedescendant")).toBe(leaf.id);

    expect(crumbs.select("root")).toBe(true);
    expect(group.getAttribute("aria-activedescendant")).toBe(root.id);
    expect(root.getAttribute("aria-current")).toBeNull();
    expect(leaf.getAttribute("aria-current")).toBe("page");

    crumbs.setMaxVisible(1);
    expect(list.children).toHaveLength(1);
    expect(list.children[0].children[0].textContent).toBe("Leaf");
    crumbs.disabled = true;
    expect(group.getAttribute("aria-activedescendant")).toBeNull();
    expect(group.getAttribute("tabindex")).toBe("-1");
    crumbs.disabled = false;
    crumbs.setSegments([]);
    expect(list.children).toHaveLength(0);
    expect(group.getAttribute("aria-activedescendant")).toBeNull();
  } finally {
    mirror.dispose();
  }
});
