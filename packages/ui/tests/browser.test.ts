import { Group } from "@fourjs/scene";
import { expect, it, vi } from "vitest";
import {
  Await,
  Banner,
  Button,
  CanvasViewWidget,
  Chart,
  Checkbox,
  DataTableWidget,
  FlameGraphWidget,
  FloatingWindow,
  Gauge,
  HotkeyCheatsheetWidget,
  ImageWidget,
  KeyframeDopeSheet,
  Label,
  LogConsoleWidget,
  LayerMatrixWidget,
  List,
  Menu,
  MessageBoard,
  Modal,
  NodeGraphWidget,
  OptionGroup,
  Panel,
  ProgressIndicator,
  RadioButton,
  ScrollView,
  Slider,
  Tabs,
  TextInput,
  Toggle,
  Tooltip,
  TransformInspectorWidget,
  ViewportHudWidget,
  type UIWidget,
  choose,
  mountUI,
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

it("mounts transform fields that update the inspector and reflect changes", () => {
  const inspector = new TransformInspectorWidget();
  const { ui, el } = view(inspector);
  const input = control(el(inspector), "Position X");
  expect(input.tagName).toBe("INPUT");
  input.value = "2.25";
  input.fire("change");
  expect(inspector.inspectedPosition[0]).toBe(2.25);
  inspector.setPosition(4, 0, 0);
  ui.update();
  expect(input.value).toBe("4");
  ui.dispose();
});

it("mounts layer controls that toggle the mask and symmetric grid", () => {
  const matrix = new LayerMatrixWidget({
    layers: [
      { index: 0, name: "World" },
      { index: 1, name: "Player" },
    ],
  });
  const { ui, el } = view(matrix);
  expect(el(matrix).textContent).toContain("Player");
  control(el(matrix), "Toggle Player layer").fire("click");
  expect(matrix.isLayerEnabled(1)).toBe(true);
  const cell = control(el(matrix), "World × Player");
  cell.fire("click");
  expect(matrix.canCollide(0, 1)).toBe(false);
  expect(matrix.canCollide(1, 0)).toBe(false);
  ui.update();
  expect(cell.getAttribute("aria-pressed")).toBe("false");
  ui.dispose();
});

it("mounts camera actions inside the HUD camera region", () => {
  const hud = new ViewportHudWidget({ width: 640, height: 360 });
  const { ui, el } = view(hud);
  const cube = control(el(hud), "Camera views");
  const front = control(cube, "Front");
  const bounds = hud
    .getOverlayRegions()
    .find((region) => region.id === "camera-cube");
  expect(cube.style.left).toBe(String(bounds?.x) + "px");
  front.fire("click");
  expect(hud.cameraPreset).toBe("front");
  ui.update();
  expect(front.getAttribute("aria-pressed")).toBe("true");
  ui.dispose();
  front.fire("click");
  expect(front.signal?.aborted).toBe(true);
});

function findBy(
  root: FakeElement,
  attribute: string,
  value: string,
): FakeElement {
  const visit = (element: FakeElement): FakeElement | undefined => {
    if (element.getAttribute(attribute) === value) return element;
    for (const child of element.children) {
      const found = visit(child);
      if (found) return found;
    }
  };
  const match = visit(root);
  if (!match) throw new Error("Missing " + attribute + "=" + value);
  return match;
}

it("mounts a virtualized data table with row selection and activation", () => {
  const activated: string[] = [];
  const table = new DataTableWidget({
    height: 120,
    columns: [{ id: "name", label: "Name", width: 120 }],
    getRowId: (row: string) => row,
    getCellValue: (row) => row,
    onActivateRow: (row) => activated.push(row),
  });
  table.setRows([
    "Cube",
    "Sphere",
    ...Array.from({ length: 99 }, (_, i) => "row " + i),
  ]);
  const { ui, el } = view(table);
  expect(el(table).textContent).toContain("Cube");
  expect(el(table).textContent).not.toContain("row 98");
  const row = findBy(el(table), "data-row-id", "Sphere");
  row.fire("click");
  expect(table.selectedRowIds).toEqual(["Sphere"]);
  el(table).key("Enter");
  expect(activated).toEqual(["Sphere"]);
  ui.update();
  expect(
    findBy(el(table), "data-row-id", "Sphere").getAttribute("aria-selected"),
  ).toBe("true");
  const scroll = findBy(el(table), "data-four", "data-table-scroll");
  scroll.scrollTop = 98 * 24;
  scroll.fire("scroll");
  expect(scroll.textContent).toContain("row 98");
  expect(scroll.textContent).not.toContain("Cube");
  ui.dispose();
});

it("mounts flame graph bars with actions to inspect and zoom", () => {
  const graph = new FlameGraphWidget();
  graph.setRootSamples([
    {
      id: "shadow",
      name: "Shadow Pass",
      category: "Render",
      startMs: 0,
      durationMs: 1,
    },
  ]);
  const { ui, el } = view(graph);
  const bar = findBy(el(graph), "data-frame-id", "shadow");
  expect(bar.textContent).toContain("Shadow Pass");
  bar.fire("click");
  expect(graph.selectedFrameId).toBe("shadow");
  bar.fire("dblclick");
  expect(graph.zoomedFrameId).toBe("shadow");
  ui.update();
  expect(
    findBy(el(graph), "data-frame-id", "shadow").getAttribute("aria-pressed"),
  ).toBe("true");
  ui.dispose();
});

it("mounts shortcut labels and live editable chords", () => {
  const sheet = new HotkeyCheatsheetWidget({
    bindings: [{ id: "save", category: "File", label: "Save", keys: "Ctrl+S" }],
  });
  const { ui, el } = view(sheet);
  const editor = findBy(el(sheet), "aria-label", "Shortcut for Save");
  expect(el(sheet).textContent).toContain("Save");
  expect(editor.value).toBe("Ctrl+S");
  editor.value = "shift + ctrl + s";
  editor.fire("change");
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+Shift+S");
  ui.update();
  expect(findBy(el(sheet), "aria-label", "Shortcut for Save").value).toBe(
    "Ctrl+Shift+S",
  );
  ui.dispose();
});

it("keeps widget state enumerable and refreshes a quiet tree only when a value changes", () => {
  const child = new Panel({ name: "details", visible: false, enabled: false });
  const { root, ui, el } = view(child);
  const element = el(child);
  expect(Object.fromEntries(Object.entries(child))).toMatchObject({
    name: "details",
    visible: false,
    enabled: false,
    opacity: 1,
  });
  expect(element.hidden).toBe(true);
  const hierarchy = root.subtreeHierarchyVersion;
  for (const change of [
    { name: "preview" },
    { opacity: 0.25 },
    { visible: true },
    { enabled: true },
  ]) {
    const previous = root.subtreeUiVersion;
    Object.assign(child, change);
    expect(child.uiVersion).toBeGreaterThan(previous);
    expect(root.subtreeUiVersion).toBe(child.uiVersion);
    ui.update();
    expect(element.hidden).toBe(!child.visible || !child.enabled);
    expect(root.subtreeHierarchyVersion).toBe(hierarchy);
    const current = root.subtreeUiVersion;
    Object.assign(child, change);
    expect(root.subtreeUiVersion).toBe(current);
  }
  expect(el(child)).toBe(element);
  expect(element.hidden).toBe(false);
  ui.dispose();
});

it("tracks state initialized by a Panel subclass after its base constructor", () => {
  class PreviewPanel extends Panel {
    override name = "preview";
    override visible = false;
    override enabled = true;
    override opacity = 0.5;
  }

  const child = new PreviewPanel({
    name: "base",
    visible: true,
    enabled: false,
  });
  const { root, ui, el } = view(child);
  expect(Object.fromEntries(Object.entries(child))).toMatchObject({
    name: "preview",
    visible: false,
    enabled: true,
    opacity: 0.5,
  });
  expect(el(child).hidden).toBe(true);
  const before = root.subtreeUiVersion;
  child.visible = true;
  ui.update();
  expect(el(child).hidden).toBe(false);
  expect(root.subtreeUiVersion).toBeGreaterThan(before);
  ui.dispose();

  const detached = new PreviewPanel();
  const revision = detached.uiVersion;
  detached.opacity = 0.75;
  expect(detached.uiVersion).toBeGreaterThan(revision);
  detached.dispose();
});

it("reuses nodes, projects edits and detaches only its own DOM", () => {
  const label = new Label({ text: "<b>Ready</b>", width: 90 });
  const button = new Button({ label: "Apply" });
  const { root, host, ui, el } = view(label, button);
  const node = el(label);
  expect(node.textContent).toBe("<b>Ready</b>");
  expect(host.children[0].tagName).toBe("STYLE");
  expect(node.getAttribute("data-four")).toBe("label");
  expect(el(button).tagName).toBe("BUTTON");
  const activate = vi.fn();
  button.on("uiactivate", activate);
  const repeat = el(button).fire("keydown", { key: "Enter", repeat: true });
  expect(repeat).toHaveBeenCalled();
  el(button).fire("click", { target: node });
  expect(activate).not.toHaveBeenCalled();
  expect(el(button).getAttribute("aria-label")).toBe("Apply");
  expect(host.ownerDocument.frames.size).toBe(0);
  label.text = "Done";
  button.label = "Save";
  button.disabled = true;
  ui.update();
  expect(el(label)).toBe(node);
  expect(node.textContent).toBe("Done");
  expect(el(button).textContent).toBe("Save");
  expect(el(button).disabled).toBe(true);
  button.disabled = false;
  button.label = undefined;
  ui.update();
  expect(el(button).getAttribute("aria-disabled")).toBeNull();
  expect(el(button).getAttribute("aria-label")).toBeNull();

  const panel = new Panel();
  const added = new Label({ text: "Extra" });
  root.add(panel);
  panel.add(added);
  label.dispose();
  root.remove(label);
  ui.update();
  expect(ui.element(label)).toBeNull();
  expect(node.signal?.aborted).toBe(true);
  expect(node.parentNode).toBeNull();
  expect(el(added).parentNode).toBe(el(panel));
  const sibling = host.ownerDocument.createElement("aside");
  host.appendChild(sibling);
  const retained = el(button);
  ui.dispose();
  ui.dispose();
  ui.update();
  expect(retained.signal?.aborted).toBe(true);
  retained.fire("click");
  expect(activate).not.toHaveBeenCalled();
  expect(host.children).toEqual([sibling]);
  expect(ui.element(button)).toBeNull();
  expect(button.disposed).toBe(false);
});

it("routes click and arrow keys and preserves inactive tab contents", () => {
  const editor = new TextInput({ text: "draft" });
  const options = new OptionGroup({ options: ["Red", "Blue"] });
  const tabs = new Tabs({ contents: { Edit: editor, Color: options } });
  const { host, ui, el } = view(tabs);
  const [edit, color] = tabs.strip.buttons;
  expect(el(edit).getAttribute("role")).toBe("tab");
  expect(el(edit).getAttribute("aria-selected")).toBe("true");
  el(editor).focus();
  expect(editor.focused).toBe(true);
  expect(el(editor).key("r")).not.toHaveBeenCalled();
  expect(editor.text).toBe("draft");
  el(editor).value = "revised";
  el(editor).fire("input");
  expect(editor.text).toBe("revised");
  el(editor).blur();
  expect(editor.focused).toBe(false);
  el(color).fire("click");
  ui.update();
  expect(tabs.activeTab).toBe("Color");
  expect(el(edit).getAttribute("aria-selected")).toBe("false");
  expect(el(editor).parentNode?.hidden).toBe(true);
  const [red, blue] = options.buttons;
  el(red).fire("click");
  expect(options.selected).toBe("Red");
  expect(el(red).key("ArrowRight")).toHaveBeenCalled();
  ui.update();
  expect(options.selected).toBe("Blue");
  expect(host.ownerDocument.activeElement).toBe(el(blue));
  expect(el(blue).getAttribute("aria-checked")).toBe("true");
  tabs.activeTab = "Edit";
  ui.update();
  expect(el(editor).value).toBe("revised");
  ui.dispose();
});

it("updates checkable, value, image and canvas controls", () => {
  const checks = [new Checkbox(), new Toggle(), new RadioButton()];
  const slider = new Slider({ min: 0, max: 10, value: 2, step: 1 });
  const progress = new ProgressIndicator({ value: 0.5 });
  const image = new ImageWidget({ source: "icon.svg" });
  const chart = new Chart();
  chart.append(2);
  const canvas = new CanvasViewWidget();
  const widgets = [progress, image, chart, new Gauge(), canvas];
  const { ui, el } = view(...checks, slider, ...widgets);
  for (const widget of checks) {
    el(widget).fire("click");
    expect(widget.checked).toBe(true);
  }
  el(slider).key("ArrowRight");
  expect(slider.value).toBe(3);
  expect(el(slider).getAttribute("type")).toBe("range");
  el(slider).value = "8";
  el(slider).fire("input");
  expect(slider.value).toBe(8);
  slider.step = 0;
  progress.indeterminate = true;
  image.source = null;
  ui.update();
  expect(el(slider).getAttribute("step")).toBe("any");
  expect(el(checks[1]).getAttribute("role")).toBe("switch");
  for (const widget of widgets) {
    expect(el(widget).getAttribute("data-four")).not.toBeNull();
  }
  ui.dispose();
});

it("scrolls past a pinned banner and forwards list navigation", () => {
  const scroll = new ScrollView({ width: 180, height: 90 });
  const banner = new Banner({ sticky: true, content: "News", height: 24 });
  const body = new Panel({ height: 300 });
  scroll.add(banner, body);
  const items = ["Copy", "Cut", "Paste"];
  const list = new List({ items, rowHeight: 20, height: 40 });
  const onChoose = vi.fn();
  const menu = new Menu({ items, rowHeight: 20, height: 60, onChoose });
  const { ui, el } = view(scroll, list, menu);
  expect(el(banner).getAttribute("role")).toBe("banner");
  expect(el(banner).textContent).toContain("News");
  expect(el(banner).getAttribute("data-sticky")).toBe("true");
  el(scroll).scrollTop = 50;
  el(scroll).fire("scroll");
  ui.update();
  expect(scroll.scrollTop).toBe(50);
  expect(banner.layoutTop).toBe(0);
  expect(body.layoutTop).toBe(-26);
  scroll.scrollBy(20);
  ui.update();
  expect(el(scroll).scrollTop).toBe(70);
  el(list).key("End");
  expect(list.selectedIndex).toBe(2);
  menu.open();
  ui.update();
  el(menu).key("Home");
  el(menu).key("Enter");
  expect(onChoose).toHaveBeenCalledWith("Copy", 0);
  expect(menu.visible).toBe(false);
  ui.dispose();
});

it("routes modal dismissal and filtered choices through the host", async () => {
  const modal = new Modal({
    width: 640,
    height: 480,
    blurBackground: true,
    clickBackgroundToClose: true,
  });
  const button = new Button({ label: "OK" });
  modal.content.add(button);
  const { root, host, ui, el } = view(modal);
  modal.open();
  ui.update();
  expect(el(modal).getAttribute("role")).toBe("dialog");
  expect(el(modal).getAttribute("aria-modal")).toBe("true");
  expect(el(modal).style.backdropFilter).toContain("blur");
  expect(host.ownerDocument.activeElement).toBe(el(button));
  expect(el(modal).fire("pointerdown")).toHaveBeenCalled();
  expect(modal.closed).toBe(true);
  el(modal).fire("focus");
  expect(modal.focused).toBe(false);
  const pending = choose(root, {
    label: "Port",
    options: ["Hull", "Dover"],
    showTextFilter: true,
    selectedColor: "teal",
    visibleRows: 1,
  });
  const { dialog } = pending;
  ui.update();
  const input = el(dialog.filter!);
  expect(input.tagName).toBe("INPUT");
  input.fire("keydown", { key: "Enter", isComposing: true });
  expect(dialog.closed).toBe(false);
  expect(input.key("ArrowDown")).toHaveBeenCalled();
  expect(dialog.selectedIndex).toBe(1);
  input.value = "do";
  input.fire("input");
  ui.update();
  expect(dialog.matches).toEqual(["Dover"]);
  const row = el(dialog.buttons[1]);
  expect(row.getAttribute("role")).toBe("option");
  expect(row.getAttribute("aria-selected")).toBe("true");
  expect(row.style.backgroundColor).toBe("teal");
  expect(el(dialog.optionsContainer).style.overflowY).toBe("auto");
  row.fire("click");
  expect(dialog.closed).toBe(true);
  expect(await pending).toBe("Dover");
  ui.update();
  expect(ui.element(dialog)).toBeNull();
  ui.dispose();
});

it("captures window drags, resizes and rolls back cancellation", () => {
  const win = new FloatingWindow({ title: "Tools", headerColor: "teal" });
  const fixed = new FloatingWindow({ title: "Fixed", disableMove: true });
  const { ui, el } = view(win, fixed);
  expect(el(fixed.header).style.cursor).toBe("default");
  const header = el(win.header);
  expect(header.textContent).toContain("Tools");
  expect(header.style.backgroundColor).toBe("teal");
  expect(el(win.closeButton).textContent).toBe("×");
  header.fire("pointerdown");
  expect(header.setPointerCapture).toHaveBeenCalledWith(3);
  header.fire("pointermove", { clientX: 160, clientY: 145 });
  header.fire("pointerup");
  expect(win.x).toBeCloseTo(120);
  expect(win.y).toBeCloseTo(115);
  for (const [edge, grip] of win.grips) {
    const handle = el(grip);
    expect(handle.getAttribute("data-edge")).toBe(edge);
    handle.fire("pointerdown");
    expect(win.gesture).toBe(edge);
    handle.fire("pointermove", { clientX: 180, clientY: 160 });
    handle.fire("pointercancel");
    expect(win.width).toBe(300);
    expect(win.height).toBe(200);
    expect(win.gesture).toBeNull();
  }
  el(win.closeButton).fire("click");
  expect(win.closed).toBe(true);
  ui.dispose();
});

it("advances tooltips and notices and replaces pending content", async () => {
  const target = new Button();
  const tip = new Tooltip({ target, text: "Help", delaySeconds: 0.25 });
  const board = new MessageBoard({ fadeOutSec: 0.25 });
  const task = new Await({
    value: Promise.resolve("Complete"),
    loading: "Pending",
    render: (value) => value,
  });
  const { ui, el } = view(target, tip, board, task);
  expect(el(board).getAttribute("data-placement")).toBe("top");
  const first = board.show({ message: "Copied", durationSec: 0.25 });
  const next = board.show({ message: "Saved" });
  expect(el(task).textContent).toContain("Pending");
  el(target).fire("pointerenter");
  ui.update(0.25);
  expect(tip.visible).toBe(true);
  expect(el(tip).textContent).toBe("Help");
  expect(el(first.content).textContent).toBe("Copied");
  el(target).fire("pointerleave");
  el(next.closerButton!).fire("click");
  await task.settled;
  ui.update(0.25);
  expect(tip.visible).toBe(false);
  expect(el(task).textContent).toContain("Complete");
  expect(ui.element(first)).toBeNull();
  expect(ui.element(next)).toBeNull();
  ui.dispose();
});

it("allows custom decoration with default styling disabled", () => {
  const host = new FakeDocument().createElement("main");
  const root = new Panel({ name: "custom", width: 80, height: 40 });
  const ui = mountUI(root, host, {
    auto: false,
    styles: false,
    decorate(widget, node) {
      node.setAttribute("data-test", widget.name);
    },
  });
  ui.update();
  expect(host.children).toHaveLength(1);
  expect(ui.element(root)?.getAttribute("data-test")).toBe("custom");
  expect(host.ownerDocument.frames.size).toBe(0);
  root.dispose();
  ui.update();
  expect(ui.element(root)).toBeNull();
  ui.dispose();
});

it("works without an animation clock", () => {
  const doc = new FakeDocument();
  Reflect.deleteProperty(doc, "defaultView");
  const root = new Panel();
  const ui = mountUI(root, doc.createElement("main"));
  expect(ui.element(root)).not.toBeNull();
  expect(doc.frames.size).toBe(0);
  ui.dispose();
});

it("advances from frame timestamps and cancels outstanding work", () => {
  const doc = new FakeDocument();
  const host = doc.createElement("main");
  const board = new MessageBoard({ fadeOutSec: 0, placement: "bottom" });
  const message = board.show({ message: "Brief", durationSec: 0.01 });
  const ui = mountUI(board, host);
  expect(ui.element(board)?.getAttribute("data-placement")).toBe("bottom");
  expect(doc.frames.size).toBe(1);
  doc.tick(100);
  doc.tick(120);
  expect(message.closed).toBe(true);
  expect(doc.frames.size).toBe(1);
  ui.dispose();
  expect(doc.frames.size).toBe(0);
  expect(host.children).toHaveLength(0);
  expect(board.disposed).toBe(false);
});

it("captures a nested custom title in desktop coordinates", () => {
  const title = new Panel();
  const child = new Label({ text: "Tools" });
  title.add(child);
  const frame = new FloatingWindow({ title });
  const { el, ui } = view(frame);
  const handle = el(child);
  handle.fire("pointerdown");
  expect(handle.setPointerCapture).toHaveBeenCalledWith(3);
  handle.fire("pointermove", { clientX: 152, clientY: 130 });
  handle.fire("pointerup");
  expect(frame.x).toBeCloseTo(112);
  expect(frame.y).toBeCloseTo(100);
  ui.dispose();
});

it("drops retained elements when an ordinary scene node adopts a widget", () => {
  const label = new Label({ text: "moving" });
  const scope = new Panel().add(label);
  const { ui, el } = view(scope);
  const previous = el(label);
  new Group().add(label);
  ui.update();
  expect(ui.element(label)).toBeNull();
  expect(previous.parentNode).toBeNull();
  expect(previous.signal?.aborted).toBe(true);
  scope.add(label);
  ui.update();
  expect(el(label).parentNode).toBe(el(scope));
  ui.dispose();
});

it("reevaluates inherited state on moves without recreating elements", () => {
  const options = new OptionGroup({ options: ["red", "blue"], disabled: true });
  const destination = new Panel();
  const { ui, el } = view(options, destination);
  const button = options.buttons[1];
  const original = el(button);
  expect(original.disabled).toBe(true);
  destination.add(button);
  ui.update();
  expect(el(button)).toBe(original);
  expect(original.parentNode).toBe(el(destination));
  expect(original.disabled).toBe(false);
  options.add(button);
  ui.update();
  expect(original.disabled).toBe(true);
  ui.dispose();
});

it("runs custom layout hooks on quiet frames and releases them after moves", () => {
  const hook = vi.fn();
  class CustomPanel extends Panel {
    override arrange(): void {
      super.arrange();
      hook();
    }
  }
  const custom = new CustomPanel();
  const a = new Panel().add(custom);
  const b = new Panel();
  const { ui, root } = view(a, b);
  hook.mockClear();
  ui.update();
  expect(hook).toHaveBeenCalledOnce();
  b.add(custom);
  ui.update();
  b.remove(custom);
  ui.update();
  const measure = vi.spyOn(root, "measure");
  ui.update();
  expect(measure).not.toHaveBeenCalled();
  ui.dispose();
});

it("updates only changed branches while preserving sibling order and clean descendants", () => {
  const left = new Label({ text: "left" });
  const right = new Label({ text: "right" });
  const branch = new Panel().add(new Panel().add(left, right));
  const sibling = new Panel().add(new Label({ text: "quiet" }));
  const { root, ui, el } = view(branch, sibling);
  const parent = el(right).parentNode!;
  right.text = "changed";
  right.text = "changed again";
  ui.update();
  expect(parent.children).toEqual([el(left), el(right)]);
  expect(el(right).textContent).toBe("changed again");
  left.text = "a";
  right.text = "b";
  ui.update();
  expect(parent.textContent).toBe("ab");
  left.enabled = false;
  right.visible = false;
  ui.update();
  expect(el(left).hidden).toBe(true);
  expect(el(right).hidden).toBe(true);
  left.text = "disabled";
  ui.update();
  root.add(new Panel());
  ui.update();
  expect(el(sibling).textContent).toBe("quiet");
  expect(el(left).textContent).toBe("disabled");
  ui.dispose();
});

function authoringPart(
  root: FakeElement,
  part: string,
): FakeElement | undefined {
  if (root.getAttribute("data-four") === part) return root;
  for (const child of root.children) {
    const found = authoringPart(child, part);
    if (found) return found;
  }
  return undefined;
}

it("renders graph nodes and ports and connects them through the mounted controls", () => {
  const graph = new NodeGraphWidget({
    nodes: [
      {
        id: "a",
        title: "Source",
        kind: "data",
        x: 0,
        y: 0,
        outputs: [
          { id: "out", label: "Color", direction: "output", dataType: "color" },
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
    ],
  });
  const { ui, el } = view(graph);
  const element = el(graph);
  expect(element.textContent).toContain("Source");
  expect(element.textContent).toContain("Target");
  authoringPart(element, "graph-node-title")?.fire("click");
  expect(graph.selectedNodeIds).toEqual(["a"]);
  authoringPart(element, "graph-output")?.fire("click");
  authoringPart(element, "graph-input")?.fire("click");
  expect(graph.edges).toHaveLength(1);
  ui.update();
  expect(authoringPart(element, "graph-edge")).toBeDefined();
  const title = authoringPart(element, "graph-node-title");
  title?.fire("pointerdown", { clientX: 20, clientY: 20 });
  title?.fire("pointermove", { clientX: 60, clientY: 40 });
  title?.fire("pointerup", { clientX: 60, clientY: 40 });
  expect(graph.getNode("a")).toMatchObject({ x: 40, y: 20 });
  expect(graph.undo()).toBe(true);
  expect(graph.getNode("a")).toMatchObject({ x: 0, y: 0 });
  ui.dispose();
});

it("renders dope sheet tracks and keyframes and reflects browser selection and scrubbing", () => {
  const sheet = new KeyframeDopeSheet({
    tracks: [
      {
        id: "position",
        name: "Position",
        keyframes: [{ id: "x", time: 1, value: 1 }],
      },
    ],
  });
  const { ui, el } = view(sheet);
  const element = el(sheet);
  expect(element.textContent).toContain("Position");
  authoringPart(element, "dope-keyframe")?.fire("click");
  expect(sheet.selectedKeyframes).toEqual([
    { trackId: "position", keyframeId: "x" },
  ]);
  const playhead = authoringPart(element, "dope-playhead");
  expect(playhead).toBeDefined();
  if (playhead) {
    playhead.value = "2";
    playhead.fire("input");
  }
  expect(sheet.currentTime).toBe(2);
  ui.dispose();
});

it("renders updated console entries and binds a native command input", () => {
  const log = new LogConsoleWidget({
    onCommand: (command) => "Result " + command,
  });
  const { ui, el } = view(log);
  const element = el(log);
  const entry = log.info("Ready");
  ui.update();
  expect(element.textContent).toContain("Ready");
  authoringPart(element, "log-entry")?.fire("click");
  expect(log.selectedEntryId).toBe(entry.id);
  const input = authoringPart(element, "log-command");
  expect(input).toBeDefined();
  if (input) {
    input.value = "check";
    input.key("Enter");
  }
  ui.update();
  expect(element.textContent).toContain("Result check");
  ui.dispose();
});

function all(root: FakeElement, part: string): FakeElement[] {
  const own = root.getAttribute("data-four") === part ? [root] : [];
  return own.concat(root.children.flatMap((child) => all(child, part)));
}

function one(root: FakeElement, part: string, index = 0): FakeElement {
  const found = all(root, part).at(index);
  if (!found) throw new Error("Missing part: " + part);
  return found;
}

function byText(root: FakeElement, text: string): FakeElement {
  const visit = (element: FakeElement): FakeElement | undefined => {
    for (const child of element.children) {
      const found = visit(child);
      if (found) return found;
    }
    return element.textContent === text ? element : undefined;
  };
  const match = visit(root);
  if (!match) throw new Error("Missing text: " + text);
  return match;
}

it("resizes, sorts, filters and range-selects a data table, and ignores input while disabled", () => {
  const table = new DataTableWidget({
    height: 240,
    columns: [
      { id: "name", label: "Name", width: 120, sortable: true },
      {
        id: "size",
        label: "Size",
        width: 80,
        align: "right",
        sortable: false,
      },
    ],
    getRowId: (row: string) => row,
    getCellValue: (row, column) => (column === "name" ? row : row.length),
  });
  table.setRows(["bb", "a", "ccc"]);
  const { ui, el } = view(table);
  const root = el(table);
  const grip = control(root, "Resize Name");
  const width = () => table.columns[0].width;

  grip.fire("pointerdown", { button: 2 });
  grip.fire("pointermove", { clientX: 190 });
  expect(width()).toBe(120);
  grip.fire("pointerdown", { clientX: 100 });
  grip.fire("pointermove", { pointerId: 9, clientX: 150 });
  grip.fire("pointerup", { pointerId: 9 });
  grip.fire("pointermove", { clientX: 130 });
  expect(width()).toBe(150);
  grip.fire("pointerup");
  grip.fire("pointermove", { clientX: 200 });
  expect(width()).toBe(150);
  grip.key("ArrowLeft");
  expect(width()).toBe(142);
  grip.key("ArrowRight");
  grip.key("Enter");
  expect(width()).toBe(150);

  const sort = byText(root, "Name");
  sort.fire("click");
  ui.update();
  expect(table.sortState?.direction).toBe("asc");
  expect(byText(root, "Size").tagName).toBe("SPAN");
  sort.fire("click");
  ui.update();
  expect(table.sortState?.direction).toBe("desc");

  const row = (id: string) => findBy(root, "data-row-id", id);
  row("ccc").fire("click");
  row("a").fire("click", { shiftKey: true });
  expect([...table.selectedRowIds].sort()).toEqual(["a", "bb", "ccc"]);
  row("bb").fire("click");
  row("a").fire("click", { ctrlKey: true });
  expect([...table.selectedRowIds].sort()).toEqual(["a", "bb"]);

  const search = control(root, "Filter rows");
  search.value = "c";
  search.fire("input");
  ui.update();
  expect(table.filter).toBe("c");
  expect(root.textContent).not.toContain("bb");

  table.enabled = false;
  ui.update();
  search.value = "zzz";
  search.fire("input");
  sort.fire("click");
  grip.key("ArrowRight");
  grip.fire("pointerdown");
  row("ccc").fire("click");
  row("ccc").fire("dblclick");
  expect(table.filter).toBe("c");
  expect(table.sortState?.direction).toBe("desc");
  expect(width()).toBe(150);
  expect(search.disabled).toBe(true);
  expect(grip.disabled).toBe(true);
  ui.dispose();
});

it("searches and zooms a flame graph from its toolbar and bars", () => {
  const graph = new FlameGraphWidget();
  graph.setRootSamples([
    {
      id: "frame",
      name: "Frame",
      category: "Render",
      startMs: 0,
      durationMs: 10,
      children: [
        {
          id: "shadow",
          name: "Shadow",
          category: "Render",
          startMs: 1,
          durationMs: 4,
        },
      ],
    },
  ]);
  const { ui, el } = view(graph);
  const root = el(graph);
  const zoom = byText(root, "Zoom selection");
  const reset = byText(root, "Reset zoom");
  expect(zoom.disabled).toBe(true);
  zoom.fire("click");
  expect(graph.zoomedFrameId).toBeNull();

  const search = control(root, "Find frames");
  search.value = "shad";
  search.fire("input");
  ui.update();
  expect(
    findBy(root, "data-frame-id", "shadow").getAttribute("data-matched"),
  ).toBe("true");

  findBy(root, "data-frame-id", "shadow").fire("click");
  ui.update();
  expect(root.textContent).toContain("4.00 ms total");
  zoom.fire("click");
  expect(graph.zoomedFrameId).toBe("shadow");
  ui.update();
  expect(all(root, "flame-bar").length).toBeGreaterThan(0);
  reset.fire("click");
  expect(graph.zoomedFrameId).toBeNull();
  ui.update();
  findBy(root, "data-frame-id", "shadow").fire("dblclick");
  expect(graph.zoomedFrameId).toBe("shadow");

  graph.setRootSamples([]);
  ui.update();
  expect(all(root, "flame-bar")).toHaveLength(0);

  graph.enabled = false;
  ui.update();
  search.value = "other";
  search.fire("input");
  reset.fire("click");
  expect(graph.searchQuery).toBe("shad");
  expect(search.disabled).toBe(true);
  ui.dispose();
});

it("filters, rebinds and resets shortcuts and reports conflicts", () => {
  const sheet = new HotkeyCheatsheetWidget({
    bindings: [
      { id: "save", category: "File", label: "Save", keys: "Ctrl+S" },
      {
        id: "undo",
        category: "Edit",
        label: "Undo",
        keys: "Ctrl+Z",
        when: "editor",
      },
      {
        id: "quit",
        category: "File",
        label: "Quit",
        keys: "Ctrl+Q",
        editable: false,
      },
    ],
  });
  const { ui, el } = view(sheet);
  const root = el(sheet);
  expect(byText(root, "Ctrl+Q").tagName).toBe("KBD");

  const category = control(root, "Shortcut category");
  category.value = String(sheet.categories.indexOf("Edit"));
  category.fire("change");
  ui.update();
  expect(sheet.activeCategory).toBe("Edit");
  expect(root.textContent).not.toContain("Save");
  category.value = "99";
  category.fire("change");
  expect(sheet.activeCategory).toBeNull();
  ui.update();
  category.value = "";
  category.fire("change");
  ui.update();

  const search = control(root, "Find shortcuts");
  search.value = "sav";
  search.fire("input");
  ui.update();
  expect(root.textContent).not.toContain("Undo");
  search.value = "";
  search.fire("input");
  ui.update();

  const keys = () => control(root, "Shortcut for Save");
  keys().value = "Ctrl+Q";
  keys().fire("keydown", { key: "Enter", isComposing: true });
  keys().fire("keydown", { key: "a" });
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+S");
  keys().key("Enter");
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+Q");
  ui.update();
  expect(root.textContent).toContain("shortcut conflict");
  control(root, "Reset shortcut for Save").fire("click");
  ui.update();
  expect(sheet.getBinding("save")?.keys).toBe("Ctrl+S");
  expect(root.textContent).not.toContain("shortcut conflict");

  sheet.enabled = false;
  ui.update();
  keys().value = "Alt+S";
  keys().fire("change");
  category.value = "0";
  category.fire("change");
  expect(keys().value).toBe("Ctrl+S");
  expect(sheet.activeCategory).toBeNull();
  expect(category.disabled).toBe(true);
  ui.dispose();
});

it("edits every transform channel and rejects blank or non-numeric values", () => {
  const inspector = new TransformInspectorWidget();
  const { ui, el } = view(inspector);
  const root = el(inspector);
  const enter = (label: string, value: string) => {
    const field = control(root, label);
    field.value = value;
    field.fire("change");
    return field;
  };
  expect(enter("Position Y", "").value).toBe("0");
  expect(enter("Position Y", "abc").value).toBe("0");
  enter("Rotation Z", "45");
  expect(inspector.inspectedRotationEuler[2]).toBeCloseTo(45);
  enter("Scale X", "3");
  expect(inspector.inspectedScale[0]).toBe(3);
  enter("Quaternion W", "0.5");
  expect(Number.isFinite(inspector.inspectedQuaternion[3])).toBe(true);

  for (const child of walk(root)) {
    if (child.tagName === "SELECT") {
      child.value = "not-an-option";
      child.fire("change");
    }
    if (child.tagName === "BUTTON") child.fire("click");
  }
  ui.update();
  expect(inspector.uniformScale).toBe(true);

  inspector.enabled = false;
  ui.update();
  expect(enter("Position X", "7").value).toBe("0");
  ui.dispose();
});

function walk(root: FakeElement): FakeElement[] {
  return [root, ...root.children.flatMap(walk)];
}

it("drives viewport tools, snapping, overlays and camera presets", () => {
  const hud = new ViewportHudWidget({ width: 640, height: 360 });
  const { ui, el } = view(hud);
  const root = el(hud);
  const choose = (label: string, value: string) => {
    const select = control(root, label);
    select.value = value;
    select.fire("change");
  };
  choose("Transform tool", "rotate");
  choose("Shading", "wireframe");
  choose("Gizmo space", "local");
  expect([hud.gizmoMode, hud.shadingMode, hud.gizmoSpace]).toEqual([
    "rotate",
    "wireframe",
    "local",
  ]);
  const grid = hud.showGrid;
  control(root, "Grid").fire("click");
  expect(hud.showGrid).toBe(!grid);
  const size = control(root, "Snap grid size");
  size.value = "2";
  size.fire("change");
  const angle = control(root, "Snap angle");
  angle.value = "30";
  angle.fire("change");
  expect([hud.snapGridSize, hud.snapAngleDegrees]).toEqual([2, 30]);
  size.value = "-1";
  size.fire("change");
  expect(size.value).toBe(String(hud.snapGridSize));
  control(root, "Top").fire("click");
  expect(hud.cameraPreset).toBe("top");
  ui.dispose();
});

it("moves collision grid focus with arrow keys", () => {
  const matrix = new LayerMatrixWidget({
    layers: [
      { index: 0, name: "World" },
      { index: 1, name: "Player" },
    ],
  });
  const { ui, el } = view(matrix);
  const cell = control(el(matrix), "World × World");
  cell.fire("focus");
  cell.key("a");
  cell.key("ArrowRight");
  expect(matrix.focusedCell).toEqual({ row: 0, col: 1 });
  ui.update();
  expect(control(el(matrix), "World × Player").tabIndex).toBe(0);
  matrix.enabled = false;
  cell.key("ArrowDown");
  expect(matrix.focusedCell).toEqual({ row: 0, col: 1 });
  ui.dispose();
});

it("drags, cancels and multi-selects graph nodes and shows groups", () => {
  const port = { label: "Value", dataType: "number" };
  const graph = new NodeGraphWidget({
    nodes: [
      {
        id: "a",
        title: "A",
        kind: "data",
        x: 0,
        y: 0,
        outputs: [{ ...port, id: "out", direction: "output" }],
      },
      {
        id: "b",
        title: "B",
        kind: "data",
        x: 220,
        y: 0,
        inputs: [{ ...port, id: "in", direction: "input" }],
      },
      { id: "c", title: "C", kind: "data", x: 0, y: 200, collapsed: true },
    ],
  });
  graph.addGroup({ title: "Cluster", x: 0, y: 0, width: 400, height: 300 });
  const { ui, el } = view(graph);
  const root = el(graph);
  expect(one(root, "graph-group").textContent).toBe("Cluster");
  expect(all(root, "graph-ports")).toHaveLength(2);

  one(root, "graph-input").fire("click");
  expect(graph.edges).toHaveLength(0);
  one(root, "graph-output").fire("click");
  one(root, "graph-output").fire("click");
  expect(one(root, "graph-output").getAttribute("aria-pressed")).toBe("true");

  const title = one(root, "graph-node-title");
  title.fire("pointermove");
  title.fire("pointerup");
  title.fire("pointerdown", { button: 2 });
  title.fire("pointerdown", { clientX: 0, clientY: 0 });
  title.fire("pointermove", { pointerId: 8, clientX: 90, clientY: 90 });
  title.fire("pointerup", { pointerId: 8, clientX: 90, clientY: 90 });
  title.fire("pointermove", { clientX: 1, clientY: 1 });
  title.fire("pointermove", { clientX: 50, clientY: 30 });
  title.fire("pointercancel");
  title.fire("pointercancel");
  expect(graph.getNode("a")).toMatchObject({ x: 0, y: 0 });
  title.fire("click");
  expect(graph.selectedNodeIds).toEqual(["a"]);

  one(root, "graph-node-title", 1).fire("click", { shiftKey: true });
  expect(graph.selectedNodeIds).toEqual(["a", "b"]);
  ui.dispose();
});

it("collapses dope sheet groups and toggles track mute, solo and lock", () => {
  const sheet = new KeyframeDopeSheet({
    tracks: ["x", "y"].map((id) => ({
      id,
      name: id,
      group: "Transform",
      keyframes: [{ id: id + "0", time: 0, value: 0 }],
    })),
  });
  const { ui, el } = view(sheet);
  const root = el(sheet);
  const track = () => sheet.tracks[0];
  for (const [part, read] of [
    ["dope-mute", () => track().muted],
    ["dope-solo", () => track().solo],
    ["dope-lock", () => track().locked],
  ] as const) {
    one(root, part).fire("click");
    expect(read()).toBe(true);
    ui.update();
    expect(one(root, part).getAttribute("aria-pressed")).toBe("true");
  }
  one(root, "dope-group").fire("click");
  expect(sheet.isGroupCollapsed("Transform")).toBe(true);
  ui.update();
  expect(all(root, "dope-track")).toHaveLength(0);
  expect(one(root, "dope-group").getAttribute("aria-expanded")).toBe("false");
  ui.dispose();
});

it("recalls console history with the arrow keys and labels repeated entries", () => {
  const log = new LogConsoleWidget({ onCommand: () => undefined });
  const { ui, el } = view(log);
  const root = el(log);
  log.warn("Slow", "gpu", 0, "17 ms");
  log.warn("Slow", "gpu", 0, "17 ms");
  ui.update();
  expect(one(root, "log-entry").textContent).toBe(
    "[WARN] [gpu] Slow (×2) | 17 ms",
  );
  const input = one(root, "log-command");
  input.value = "first";
  input.key("Enter");
  input.fire("keydown", { key: "Enter", isComposing: true });
  input.key("ArrowUp");
  expect(input.value).toBe("first");
  input.key("ArrowDown");
  expect(input.value).toBe("");
  input.value = "typed";
  input.key("a");
  expect(input.value).toBe("typed");
  log.disabled = true;
  ui.update();
  input.key("ArrowUp");
  expect(input.value).toBe("typed");
  expect(input.disabled).toBe(true);
  ui.dispose();
});

it("ignores browser control input while the widget is disabled", () => {
  const inspector = new TransformInspectorWidget();
  const table = new DataTableWidget({
    columns: [{ id: "name", label: "Name", width: 120 }],
    getRowId: (row: string) => row,
    getCellValue: (row) => row,
  });
  table.setRows(["Cube", "Sphere"]);
  const { el, ui } = view(inspector, table);
  const position = control(el(inspector), "Position X");
  const filter = control(el(table), "Filter rows");

  inspector.disabled = true;
  table.disabled = true;
  ui.update();
  expect(position.disabled).toBe(true);
  expect(filter.disabled).toBe(true);
  position.value = "8";
  position.fire("change");
  filter.value = "cube";
  filter.fire("input");
  expect(inspector.inspectedPosition[0]).toBe(0);
  expect(position.value).toBe("0");
  expect(table.filteredRowCount).toBe(2);

  inspector.disabled = false;
  table.disabled = false;
  ui.update();
  position.value = "8";
  position.fire("change");
  filter.value = "cube";
  filter.fire("input");
  expect(inspector.inspectedPosition[0]).toBe(8);
  expect(table.filteredRowCount).toBe(1);
  ui.dispose();
});
