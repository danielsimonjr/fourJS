import { expect, it, vi } from "vitest";
import {
  Banner,
  Button,
  DataTableWidget,
  FlameGraphWidget,
  FloatingWindow,
  HotkeyCheatsheetWidget,
  KeyframeDopeSheet,
  LayerMatrixWidget,
  LogConsoleWidget,
  MessageBoard,
  Modal,
  NodeGraphWidget,
  Panel,
  ScrollView,
  Slider,
  TextInput,
  Tooltip,
  TransformInspectorWidget,
  ViewportHudWidget,
  choose,
  mountUI,
  type UIWidget,
} from "../src/index.js";

class FakeDocument {
  activeElement: FakeElement | null = null;
  readonly frames = new Map<number, (time: number) => void>();
  #next = 0;
  readonly defaultView = {
    requestAnimationFrame: (callback: (time: number) => void) => {
      this.frames.set(++this.#next, callback);
      return this.#next;
    },
    cancelAnimationFrame: (id: number) => this.frames.delete(id),
  };

  tick(time: number) {
    const callbacks = [...this.frames.values()];
    this.frames.clear();
    for (const callback of callbacks) callback(time);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(this, tag.toUpperCase());
  }
}

type Listener = (event: object) => void;
type AddOptions = { signal: AbortSignal };

class FakeElement {
  parentNode: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly style: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, Listener[]>();
  readonly setPointerCapture = vi.fn();
  signal?: AbortSignal;
  scrollTop = 0;
  hidden = false;
  disabled = false;
  tabIndex = -1;
  value = "";
  #text = "";

  constructor(
    readonly ownerDocument: FakeDocument,
    readonly tagName: string,
  ) {}

  get textContent(): string {
    return this.#text + this.children.map((c) => c.textContent).join("");
  }

  set textContent(text: string) {
    for (const child of [...this.children]) child.remove();
    this.#text = text;
  }

  appendChild(child: FakeElement) {
    return this.insertBefore(child, null);
  }

  insertBefore(child: FakeElement, before: FakeElement | null) {
    if (before === child) return child;
    child.remove();
    const index = before ? this.children.indexOf(before) : this.children.length;
    if (index < 0) throw new Error("Invalid sibling");
    this.children.splice(index, 0, child);
    child.parentNode = this;
    return child;
  }

  remove() {
    const siblings = this.parentNode?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }

  getBoundingClientRect() {
    return { width: 640, height: 480, left: 10, top: 20 };
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string) {
    this.attrs.delete(name);
  }

  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement?.blur();
    this.ownerDocument.activeElement = this;
    this.fire("focus");
  }

  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    this.fire("blur");
  }

  addEventListener(type: string, callback: Listener, options: AddOptions) {
    if (this.signal !== options.signal) {
      this.signal = options.signal;
      this.signal.addEventListener("abort", () => this.listeners.clear());
    }
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback]);
  }

  fire(type: string, data: object = {}) {
    const preventDefault = vi.fn();
    const event = {
      type,
      target: this,
      key: "",
      code: "",
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ctrlKey: false,
      repeat: false,
      pointerId: 3,
      button: 0,
      clientX: 140,
      clientY: 130,
      preventDefault,
      ...data,
    };
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    return preventDefault;
  }

  key(key: string) {
    return this.fire("keydown", { key, code: key });
  }
}

function view(...widgets: UIWidget[]) {
  const root = new Panel({ width: 640, height: 480 });
  root.add(...widgets);
  const host = new FakeDocument().createElement("main");
  const ui = mountUI(root, host, { auto: false });
  const el = (widget: UIWidget): FakeElement => {
    const element: unknown = ui.element(widget);
    if (!(element instanceof FakeElement)) throw new Error("Missing element");
    return element;
  };
  return { root, host, ui, el };
}

function control(root: FakeElement, label: string): FakeElement {
  const result = findControl(root, label);
  if (!result) throw new Error("Missing control: " + label);
  return result;
}

function findControl(
  root: FakeElement,
  label: string,
): FakeElement | undefined {
  for (const child of root.children) {
    if (child.getAttribute("aria-label") === label) return child;
    const nested = findControl(child, label);
    if (nested) return nested;
  }
}

function all(root: FakeElement, part: string): FakeElement[] {
  const own = root.getAttribute("data-four") === part ? [root] : [];
  return own.concat(root.children.flatMap((child) => all(child, part)));
}

function one(root: FakeElement, part: string, index = 0): FakeElement {
  const found = all(root, part)[index];
  if (!found) throw new Error("Missing part: " + part);
  return found;
}

const nodes = () =>
  [
    {
      id: "a",
      title: "Source",
      kind: "data",
      x: 0,
      y: 0,
      outputs: [
        { id: "c", label: "Color", direction: "output", dataType: "color" },
        { id: "n", label: "Number", direction: "output", dataType: "number" },
      ],
    },
    {
      id: "b",
      title: "Target",
      kind: "data",
      x: 220,
      y: 0,
      inputs: [
        { id: "in", label: "Tint", direction: "input", dataType: "color" },
      ],
    },
  ] as const;

it("keeps one pending output and connects only compatible ports", () => {
  const graph = new NodeGraphWidget({ nodes: nodes() });
  graph.addGroup({
    id: "g",
    title: "Group",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
  });
  const { ui, el } = view(graph);
  const root = el(graph);
  expect(one(root, "graph-group").textContent).toBe("Group");
  const color = one(root, "graph-output", 0);
  const number = one(root, "graph-output", 1);
  one(root, "graph-input").fire("click");
  expect(graph.edges).toHaveLength(0);
  color.fire("click");
  number.fire("click");
  expect(color.getAttribute("aria-pressed")).toBe("false");
  expect(number.getAttribute("aria-pressed")).toBe("true");
  one(root, "graph-input").fire("click");
  expect(graph.edges).toHaveLength(0);
  graph.setNodeCollapsed("b", true);
  ui.update();
  expect(one(root, "graph-output", 1).getAttribute("aria-pressed")).toBe(
    "true",
  );
  one(root, "graph-output", 0).fire("click");
  expect(one(root, "graph-output", 1).getAttribute("aria-pressed")).toBe(
    "false",
  );
  graph.setNodeCollapsed("b", false);
  ui.update();
  one(root, "graph-input").fire("click");
  expect(graph.edges).toHaveLength(1);
  graph.setNodeCollapsed("a", true);
  graph.setNodeCollapsed("b", true);
  ui.update();
  expect(all(root, "graph-edge")).toHaveLength(1);
  ui.dispose();
});

it("does not select after a drag and restores a cancelled drag", () => {
  const graph = new NodeGraphWidget({ nodes: nodes() });
  const { ui, el } = view(graph);
  const root = el(graph);
  const title = one(root, "graph-node-title");
  title.fire("pointerdown", { clientX: 0, clientY: 0 });
  title.fire("pointerup", { pointerId: 99, clientX: 50, clientY: 0 });
  title.fire("pointermove", { clientX: 50, clientY: 0 });
  title.fire("click");
  expect(graph.selectedNodeIds).toEqual([]);
  title.fire("pointercancel");
  expect(graph.getNode("a")).toMatchObject({ x: 0, y: 0 });
  title.fire("pointerup", { clientX: 50, clientY: 0 });
  expect(graph.getNode("a")).toMatchObject({ x: 0, y: 0 });
  title.fire("pointerdown", { clientX: 0, clientY: 0 });
  title.fire("pointermove", { clientX: 50, clientY: 0 });
  title.disabled = true;
  title.fire("pointerup", { clientX: 50, clientY: 0 });
  expect(graph.getNode("a")).toMatchObject({ x: 0, y: 0 });
  title.fire("click");
  expect(graph.selectedNodeIds).toEqual([]);
  graph.setNodeCollapsed("a", true);
  ui.update();
  const small = one(root, "graph-node-title");
  small.fire("pointerdown", { clientX: 0, clientY: 0 });
  small.fire("pointermove", { clientX: 30, clientY: 0 });
  small.fire("pointercancel");
  expect(one(root, "graph-node").style.height).toBe("26px");
  ui.dispose();
});

it("shows selected keyframes and hides keyframes beyond the duration", () => {
  const sheet = new KeyframeDopeSheet({
    duration: 4,
    tracks: [
      {
        id: "p",
        name: "Position",
        keyframes: [
          { id: "a", time: 1, value: 1 },
          { id: "b", time: 2, value: 2 },
          { id: "c", time: 9, value: 3 },
        ],
      },
    ],
  });
  sheet.selectKeyframe("p", "a");
  sheet.selectKeyframe("p", "b", true);
  const { ui, el } = view(sheet);
  const root = el(sheet);
  const keys = all(root, "dope-keyframe");
  expect(sheet.duration).toBe(4);
  expect(keys.map((k) => k.getAttribute("aria-pressed"))).toEqual([
    "true",
    "true",
  ]);
  const playhead = one(root, "dope-playhead");
  playhead.disabled = true;
  playhead.value = "3";
  playhead.fire("input");
  expect(sheet.currentTime).toBe(0);
  ui.dispose();
});

it("submits console commands only from a finished Enter key", () => {
  const onCommand = vi.fn(() => "ok");
  const log = new LogConsoleWidget({ onCommand });
  log.info("same", "app", 0, "more");
  log.info("same", "app", 0, "more");
  const { ui, el } = view(log);
  const root = el(log);
  expect(one(root, "log-entry").textContent).toContain("same");
  expect(one(root, "log-entry").textContent).toContain("| more");
  const input = one(root, "log-command");
  input.value = "run";
  input.fire("keydown", { key: "Enter", isComposing: true });
  expect(onCommand).not.toHaveBeenCalled();
  expect(input.fire("keydown", { key: "a" })).not.toHaveBeenCalled();
  input.value = "   ";
  input.fire("keydown", { key: "Enter" });
  expect(input.value).toBe("   ");
  input.value = "run";
  input.fire("keydown", { key: "Enter" });
  expect(input.value).toBe("");
  input.fire("keydown", { key: "ArrowUp" });
  expect(input.value).toBe("run");
  input.fire("keydown", { key: "ArrowDown" });
  expect(input.value).toBe("");
  log.setPinnedToBottom(false);
  ui.update();
  input.disabled = true;
  input.value = "no";
  input.fire("keydown", { key: "Enter" });
  expect(onCommand).toHaveBeenCalledTimes(1);
  ui.dispose();
});

it("reflects slider range, banner stickiness and window position changes", () => {
  const slider = new Slider({ min: 0, max: 10, value: 2, step: 1 });
  const banner = new Banner({ sticky: false, content: "News", height: 24 });
  const win = new FloatingWindow({ title: "Tools" });
  const tip = new Tooltip({ target: banner, text: "Help", delaySeconds: 0 });
  const { ui, el } = view(slider, banner, win, tip);
  expect(el(banner).getAttribute("data-sticky")).toBe("false");
  slider.max = 20;
  slider.step = 0;
  win.moveTo(30, 40);
  tip.text = "More";
  ui.update();
  expect(el(slider).getAttribute("max")).toBe("20");
  expect(el(slider).getAttribute("step")).toBe("any");
  expect(el(win).style.left).toBe("30px");
  expect(el(win).style.top).toBe("40px");
  expect(el(tip).textContent).toBe("More");
  expect(el(tip).style.opacity).toBe("0");
  ui.dispose();
});

it("ignores native events that come from another element", () => {
  const button = new Button({ label: "Go" });
  const activate = vi.fn();
  button.on("uiactivate", activate);
  const input = new TextInput({ text: "ab" });
  const slider = new Slider({ min: 0, max: 10, value: 2 });
  const scroll = new ScrollView({ width: 100, height: 50 });
  scroll.add(new Panel({ height: 300 }));
  const { ui, el } = view(button, input, slider, scroll);
  const other = { target: {} };
  el(input).value = "zz";
  el(slider).value = "9";
  el(scroll).scrollTop = 20;
  el(input).fire("focus", other);
  el(input).fire("blur", other);
  el(input).fire("input", other);
  el(slider).fire("input", other);
  el(scroll).fire("scroll", other);
  el(button).fire("keydown", { ...other, key: "Enter" });
  el(button).fire("pointerdown", other);
  expect(input.focused).toBe(false);
  expect(input.text).toBe("ab");
  expect(slider.value).toBe(2);
  expect(scroll.scrollTop).toBe(0);
  const held = el(button).fire("keydown", { key: "Enter", repeat: true });
  expect(held).toHaveBeenCalled();
  expect(
    el(button).fire("keydown", { key: "a", repeat: true }),
  ).not.toHaveBeenCalled();
  expect(activate).not.toHaveBeenCalled();
  ui.dispose();
});

it("does not tint a dialog option that has the neutral colour", () => {
  const root = new Panel({ width: 640, height: 480 });
  const host = new FakeDocument().createElement("main");
  const ui = mountUI(root, host, { auto: false });
  const pending = choose(root, {
    label: "Port",
    options: ["Hull"],
    selectedColor: "#f5f5f5",
  });
  ui.update();
  const option = pending.dialog.optionsContainer.children[0] as UIWidget;
  const element = ui.element(option) as unknown as FakeElement;
  element.fire("pointerdown");
  ui.update();
  expect(element.style.backgroundColor ?? "").toBe("");
  ui.dispose();
});

const table = (onActivateRow?: (row: string) => void) => {
  const widget = new DataTableWidget({
    height: 60,
    rowHeight: 20,
    columns: [{ id: "n", label: "Name", width: 100 }],
    getRowId: (row: string) => row,
    getCellValue: (row) => row,
    onActivateRow,
  });
  widget.setRows(["a", "b", "c", "d", "e", "f"]);
  return widget;
};

function tags(root: FakeElement, tag: string): FakeElement[] {
  const own = root.tagName === tag ? [root] : [];
  return own.concat(root.children.flatMap((child) => tags(child, tag)));
}

it("scrolls a data table to follow the focused row and ignores disabled rows", () => {
  const activate = vi.fn();
  const widget = table(activate);
  const { ui, el } = view(widget);
  const root = el(widget);
  const cell = tags(root, "TD")[0];
  expect(cell.style.textAlign).toBe("left");
  const row = cell.parentNode!;
  row.fire("click", { shiftKey: true });
  expect([...widget.selectedRowIds]).toEqual(["a"]);
  const scroller = one(root, "data-table-scroll");
  root.focus();
  for (let i = 0; i < 5; i += 1) root.fire("keydown", { key: "ArrowDown" });
  ui.update();
  expect(scroller.scrollTop).toBeGreaterThan(0);
  for (let i = 0; i < 5; i += 1) root.fire("keydown", { key: "ArrowUp" });
  ui.update();
  expect(scroller.scrollTop).toBe(0);
  const search = tags(root, "INPUT")[0];
  search.focus();
  search.value = "typing";
  ui.update();
  expect(search.value).toBe("typing");
  const last = tags(root, "TD")[0].parentNode!;
  last.fire("dblclick");
  expect(activate.mock.calls).toHaveLength(1);
  widget.enabled = false;
  const before = [...widget.selectedRowIds];
  last.fire("click");
  last.fire("dblclick");
  expect([...widget.selectedRowIds]).toEqual(before);
  expect(activate.mock.calls).toHaveLength(1);
  ui.dispose();
});

it("keeps typed search text and ignores a disabled flame graph", () => {
  const graph = new FlameGraphWidget();
  const { ui, el } = view(graph);
  const root = el(graph);
  expect(all(root, "flame-bar")).toHaveLength(0);
  graph.setRootSamples([
    { id: "f", name: "Frame", category: "R", startMs: 0, durationMs: 4 },
  ]);
  ui.update();
  const search = tags(root, "INPUT")[0];
  search.focus();
  search.value = "Fr";
  ui.update();
  expect(search.value).toBe("Fr");
  graph.enabled = false;
  const bar = one(root, "flame-bar");
  bar.fire("click");
  bar.fire("dblclick");
  expect(graph.selectedFrameId).toBeNull();
  expect(graph.zoomedFrameId).toBeNull();
  ui.dispose();
});

it("edits shortcuts only when enabled and reports each conflict", () => {
  const sheet = new HotkeyCheatsheetWidget({
    bindings: [
      { id: "save", category: "File", label: "Save", keys: "Ctrl+S" },
      { id: "sync", category: "File", label: "Sync", keys: "Ctrl+S" },
      { id: "undo", category: "Edit", label: "Undo", keys: "Ctrl+Z" },
    ],
  });
  const { ui, el } = view(sheet);
  const root = el(sheet);
  expect(root.textContent).toContain("1 shortcut conflict");
  sheet.rebind("undo", "Ctrl+Q");
  sheet.rebind("save", "Ctrl+Q");
  sheet.rebind("sync", "Ctrl+S");
  const inputs = tags(root, "INPUT");
  const search = inputs[0];
  const keys = inputs.find(
    (e) => e.getAttribute("aria-label") === "Shortcut for Save",
  )!;
  search.focus();
  search.value = "S";
  ui.update();
  expect(search.value).toBe("S");
  keys.focus();
  keys.value = "Alt+K";
  ui.update();
  expect(keys.value).toBe("Alt+K");
  expect(
    keys.fire("keydown", { key: "Enter", isComposing: true }),
  ).not.toHaveBeenCalled();
  sheet.enabled = false;
  search.value = "zzz";
  search.fire("input");
  keys.fire("change");
  expect(sheet.filter).toBe("");
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+Q");
  expect(keys.value).toBe("Ctrl+Q");
  tags(root, "BUTTON")
    .find((e) => e.getAttribute("aria-label") === "Reset shortcut for Save")!
    .fire("click");
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+Q");
  ui.dispose();
});

it("keeps the inspector value when the written value is out of range", () => {
  const inspector = new TransformInspectorWidget();
  inspector.setScale(1, 10, 1);
  inspector.setUniformScale(true);
  const { ui, el } = view(inspector);
  const field = control(el(inspector), "Scale X");
  field.value = "1e308";
  field.fire("change");
  expect(field.value).toBe("1");
  expect([...inspector.inspectedScale]).toEqual([1, 10, 1]);
  ui.dispose();
});

it("keeps focus when an arrow key leaves the layer matrix", () => {
  const matrix = new LayerMatrixWidget({
    layers: [{ index: 0, name: "World" }],
  });
  const { ui, el } = view(matrix);
  const cell = control(el(matrix), "World × World");
  cell.focus();
  cell.fire("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
  expect(cell.ownerDocument.activeElement).toBe(cell);
  ui.dispose();
});

it("hides HUD regions that do not fit in a small HUD", () => {
  const hud = new ViewportHudWidget({ width: 150, height: 100 });
  const { ui, el } = view(hud);
  expect(control(el(hud), "Camera views").hidden).toBe(true);
  ui.dispose();
});

it("stops timed, modal and removed widgets cleanly", () => {
  const modal = new Modal({ width: 640, height: 480 });
  const board = new MessageBoard({});
  const { root, ui, el } = view(modal, board);
  modal.open();
  ui.update();
  const element = el(modal);
  modal.position.z = 0.5;
  ui.update(0.1);
  expect(element.style.zIndex).toBe("50");
  board.dispose();
  modal.dispose();
  ui.update(0.1);
  expect(ui.element(modal)).toBeNull();
  expect(ui.element(board)).toBeNull();
  root.dispose();
  ui.update();
  expect(ui.element(root)).toBeNull();
  ui.dispose();
  ui.update();
});
