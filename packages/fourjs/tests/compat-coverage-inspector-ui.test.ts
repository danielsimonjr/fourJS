import { afterEach, describe, expect, it, vi } from "vitest";
import { Extension } from "../src/compat/addons/inspector/Extension.js";
import { Inspector } from "../src/compat/addons/inspector/Inspector.js";
import { RendererInspector } from "../src/compat/addons/inspector/RendererInspector.js";
import {
  getItem,
  setItem,
  storageKeys,
} from "../src/compat/addons/inspector/Storage.js";
import { Console } from "../src/compat/addons/inspector/tabs/Console.js";
import { Parameters } from "../src/compat/addons/inspector/tabs/Parameters.js";
import { Settings } from "../src/compat/addons/inspector/tabs/Settings.js";
import { Viewer } from "../src/compat/addons/inspector/tabs/Viewer.js";
import { Graph } from "../src/compat/addons/inspector/ui/Graph.js";
import { Item } from "../src/compat/addons/inspector/ui/Item.js";
import { List } from "../src/compat/addons/inspector/ui/List.js";
import { Profiler } from "../src/compat/addons/inspector/ui/Profiler.js";
import { Tab } from "../src/compat/addons/inspector/ui/Tab.js";
import { Timeline } from "../src/compat/addons/inspector/tabs/Timeline.js";
import {
  createInspectorElement,
  formatBytes,
  getText,
  HeadlessInspectorElement,
  info,
  splitCamelCase,
  splitPath,
} from "../src/compat/addons/inspector/ui/utils.js";
import {
  Value,
  ValueButton,
  ValueCheckbox,
  ValueColor,
  ValueNumber,
  ValueSelect,
  ValueSlider,
  ValueString,
} from "../src/compat/addons/inspector/ui/Values.js";

class BrowserElement extends HeadlessInspectorElement {
  private parent?: BrowserElement;
  type = "";
  min = "";
  max = "";
  private currentValue = "";

  constructor(tag: string) {
    super(tag, "");
    for (const property of ["alignSelf", "justifySelf"]) {
      let value = "";
      Object.defineProperty(this.style, property, {
        get: () => value,
        set: (next: string) => {
          if (["", "start", "end", "center"].includes(next)) value = next;
        },
      });
    }
  }

  get value(): string {
    return this.currentValue;
  }

  set value(next: string) {
    this.currentValue =
      this.type === "range"
        ? String(
            Math.max(
              Number(this.min),
              Math.min(Number(this.max), Number(next)),
            ),
          )
        : next;
  }

  override appendChild(child: BrowserElement): BrowserElement {
    child.parent?.removeChild(child);
    child.parent = this;
    super.appendChild(child);
    return child;
  }

  override removeChild(child: BrowserElement): BrowserElement {
    if (child.parent !== this)
      throw new DOMException("Node is not a child", "NotFoundError");
    child.parent = undefined;
    super.removeChild(child);
    return child;
  }
}

function useBrowserElements(): void {
  vi.stubGlobal("document", {
    createElement: (tag: string) => new BrowserElement(tag),
  });
}

describe("inspector browser state", () => {
  it("shows the node list when a restored preview is unavailable", () => {
    useBrowserElements();
    setItem("fourjs-inspector-viewer-last", {
      viewMode: "node",
      selectedNodeId: "missing",
    });
    try {
      const viewer = new Viewer();
      viewer.addNodeItem("available");
      const list = Array.from(viewer.domElement.children).find(
        (child) => child.className === "inspector-viewer-list",
      );
      expect(list?.hidden).toBe(false);
      expect(list?.textContent).toBe("available");
    } finally {
      setItem("fourjs-inspector-viewer-last", null);
    }
  });

  it("draws two previews when split mode is enabled", () => {
    const draw = vi.fn();
    vi.stubGlobal("document", {
      createElement: (tag: string) =>
        Object.assign(new BrowserElement(tag), {
          getContext: () => ({ clearRect() {}, drawImage: draw }),
        }),
    });
    const viewer = new Viewer();
    const primary = { width: 2, height: 2 };
    const comparison = { width: 3, height: 3 };
    viewer.addNodeItem("primary", { source: primary, width: 2, height: 2 });
    viewer.addNodeItem("comparison", {
      source: comparison,
      width: 3,
      height: 3,
    });
    viewer.showNodeView("primary");
    draw.mockClear();
    viewer.startSplitMode();
    expect(draw.mock.calls).toEqual([
      [primary, 0, 0, 2, 2],
      [comparison, 0, 0, 3, 3],
    ]);
    expect(viewer.domElement.textContent).toContain("Stop comparison");
  });

  it("uses the comparison controls and forwards input to the selected source", () => {
    useBrowserElements();
    const viewer = new Viewer();
    const initial = Object.assign(new EventTarget(), { width: 2, height: 2 });
    const replacement = Object.assign(new EventTarget(), {
      width: 4,
      height: 4,
    });
    const onInitial = vi.fn();
    const onReplacement = vi.fn((event: Event) => event.preventDefault());
    initial.addEventListener("wheel", onInitial);
    replacement.addEventListener("wheel", onReplacement);
    viewer.addNodeItem("primary");
    viewer.addNodeItem("initial", { source: initial, width: 2, height: 2 });
    viewer.addNodeItem("replacement", {
      source: replacement,
      width: 4,
      height: 4,
    });
    const [, , , comparison, toggle, select] = Array.from(
      viewer.domElement.children,
    );

    toggle.dispatchEvent(new Event("click"));
    expect(viewer.selectedNodeId).toBe("primary");
    expect(comparison.hidden).toBe(false);
    (select as HTMLSelectElement).value = "replacement";
    select.dispatchEvent(new Event("change"));
    expect(viewer.domElement.textContent).toContain("replacement (4 × 4)");

    const input = new Event("wheel", { cancelable: true });
    expect(comparison.dispatchEvent(input)).toBe(false);
    expect(onReplacement).toHaveBeenCalledTimes(1);
    expect(onInitial).not.toHaveBeenCalled();
    toggle.dispatchEvent(new Event("click"));
    expect(comparison.hidden).toBe(true);
    expect(select.hidden).toBe(true);
  });

  it("sets independent valid style values for both alignment axes", () => {
    useBrowserElements();
    const profiler = new Profiler();
    profiler.setHorizontalAlign("left");
    profiler.setVerticalAlign("top");
    expect(profiler.domElement.style.alignSelf).toBe("start");
    expect(profiler.domElement.style.justifySelf).toBe("start");
    profiler.setHorizontalAlign("right");
    expect(profiler.domElement.style.alignSelf).toBe("start");
    expect(profiler.domElement.style.justifySelf).toBe("end");
  });

  it("removes an unattached registered tab without asking the DOM to remove it", () => {
    useBrowserElements();
    const profiler = new Profiler();
    const tab = new Tab({ id: "detached" });
    profiler.tabs.set(tab.id, tab);
    expect(profiler.removeTab(tab.id)).toBe(true);
    expect(profiler.tabs.has(tab.id)).toBe(false);
  });

  it("removes a registered tab after its button was detached", () => {
    useBrowserElements();
    const profiler = new Profiler();
    const tab = new Tab({ id: "removed-button" });
    profiler.addTab(tab);
    const strip = profiler.domElement.children[0];
    strip.removeChild(strip.children[0]);
    expect(profiler.removeTab(tab.id)).toBe(true);
    expect(profiler.activeTabId).toBeNull();
    expect(strip.children).toHaveLength(0);
  });

  it("updates registered buttons when built-in visibility changes", () => {
    useBrowserElements();
    const profiler = new Profiler();
    const tab = new Tab({ id: "metrics" });
    profiler.addBuiltinTab(tab);
    const button = profiler.domElement.children[0].children[0];
    tab.hideBuiltin();
    expect(button.hidden).toBe(true);
    tab.showBuiltin();
    expect(button.hidden).toBe(false);
  });

  it("selects a visible tab when the active tab is removed", () => {
    useBrowserElements();
    const profiler = new Profiler();
    const active = new Tab({ id: "active" });
    const hidden = new Tab({ id: "hidden" });
    const visible = new Tab({ id: "visible" });
    profiler.addTab(active).addTab(hidden).addTab(visible);
    hidden.hide();
    profiler.removeTab(active.id);
    expect(profiler.activeTabId).toBe(visible.id);
    expect(visible.domElement.hidden).toBe(false);
  });

  it("initializes a slider from the clamped range value", () => {
    useBrowserElements();
    const slider = new ValueSlider(20, 1, 10, 1);
    expect(slider.domElement).toHaveProperty("value", "10");
    expect(slider.getValue()).toBe(10);
  });

  it("activates a grid layout and restores the list layout", () => {
    useBrowserElements();
    const list = new List();
    list.setGridStyle(2).setViewMode("grid");
    expect(list.domElement.style.display).toBe("grid");
    expect(list.domElement.style.gridTemplateColumns).toBe("repeat(2, 1fr)");
    list.setViewMode("list");
    expect(list.domElement.style.display).toBe("");
  });

  it("keeps one entry when adding an item twice or moving it to a different owner", () => {
    useBrowserElements();
    const list = new List();
    const parent = new Item("parent");
    const child = new Item("child");
    list.add(child).add(child);
    expect(list.items).toEqual([child]);
    expect(list.domElement.children).toHaveLength(1);
    parent.add(child).add(child);
    expect(list.items).toEqual([]);
    expect(list.domElement.children).toHaveLength(0);
    expect(parent.children).toEqual([child]);
    expect(parent.domElement.children[1].children).toHaveLength(1);
  });
});

describe("asynchronous timeline capture", () => {
  it("marks overlapping counter intervals unavailable and measures an isolated render", async () => {
    const statistics = { drawCalls: 0, triangles: 0, instances: 0 };
    const renderer = {
      statistics,
      async renderAsync() {
        await Promise.resolve();
        statistics.drawCalls++;
        statistics.triangles += 2;
        statistics.instances += 3;
      },
    };
    const timeline = new Timeline();
    timeline.setRenderer(renderer);
    timeline.startRecording();

    await Promise.all([renderer.renderAsync(), renderer.renderAsync()]);
    timeline.update();
    const unavailable = {
      method: "renderAsync",
      depth: 0,
      drawCalls: null,
      triangles: null,
      instances: null,
    };
    expect(timeline.frames[0]?.calls).toEqual([unavailable, unavailable]);
    expect(timeline.getCallDetail(unavailable)).toContain("unavailable");
    expect(statistics.drawCalls).toBe(2);

    await renderer.renderAsync();
    timeline.update();
    expect(timeline.frames[1]?.calls).toEqual([
      { ...unavailable, drawCalls: 1, triangles: 2, instances: 3 },
    ]);
    timeline.stopRecording();
  });

  it("counts a synchronous render once when an asynchronous render delegates to it", async () => {
    const statistics = { drawCalls: 0, triangles: 0, instances: 0 };
    const renderer = {
      statistics,
      render() {
        statistics.drawCalls++;
      },
      async renderAsync() {
        await Promise.resolve();
        this.render();
      },
    };
    const timeline = new Timeline();
    timeline.setRenderer(renderer);
    timeline.startRecording();
    await renderer.renderAsync();
    timeline.update();
    expect(timeline.frames[0]?.calls).toMatchObject([
      { method: "renderAsync", drawCalls: null },
      { method: "render", drawCalls: 1 },
    ]);
    timeline.stopRecording();
  });

  it("marks both calls unavailable when a renderer starts an asynchronous call before returning", async () => {
    const statistics = { drawCalls: 0, triangles: 0, instances: 0 };
    const renderer = {
      statistics,
      async renderEffect() {
        await Promise.resolve();
        statistics.drawCalls++;
      },
      async renderAsync() {
        await this.renderEffect();
        statistics.drawCalls++;
      },
    };
    const timeline = new Timeline();
    timeline.setRenderer(renderer);
    timeline.startRecording();
    await renderer.renderAsync();
    timeline.update();
    expect(timeline.frames[0]?.calls).toMatchObject([
      { method: "renderAsync", depth: 0, drawCalls: null },
      { method: "renderEffect", depth: 1, drawCalls: null },
    ]);
    expect(statistics.drawCalls).toBe(2);
    timeline.stopRecording();
  });

  it("records late renderer statistics and discards rejected render calls", async () => {
    const statistics = { drawCalls: 0, triangles: 0, instances: 0 };
    const renderer = {
      statistics,
      async renderAsync(fail = false) {
        await Promise.resolve();
        if (fail) throw new Error("render failed");
        statistics.drawCalls += 2;
        statistics.triangles += 5;
        statistics.instances += 3;
      },
    };
    const timeline = new Timeline();
    timeline.setRenderer(renderer);
    timeline.startRecording();
    const result = renderer.renderAsync();
    timeline.update();
    expect(timeline.frames).toHaveLength(0);
    await result;
    timeline.update();
    expect(timeline.frames[0]?.calls).toEqual([
      {
        method: "renderAsync",
        depth: 0,
        drawCalls: 2,
        triangles: 5,
        instances: 3,
      },
    ]);
    await expect(renderer.renderAsync(true)).rejects.toThrow("render failed");
    timeline.update();
    expect(timeline.frames).toHaveLength(1);
    timeline.stopRecording();
  });
});

/** Sets what a browser control would hold, then reports the edit. */
function edit(
  element: EventTarget,
  type: "input" | "change" | "click",
  state: Record<string, unknown> = {},
) {
  Object.assign(element, state);
  element.dispatchEvent(new Event(type));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("inspector value controls", () => {
  it("reads browser edits into each control", () => {
    const seen: unknown[] = [];
    const watch = <T>(value: Value<T>) =>
      value.onChange((next) => seen.push(next));
    const checkbox = new ValueCheckbox();
    const color = new ValueColor();
    const number = new ValueNumber(1, 0, 10);
    const select = new ValueSelect(["a", "b"]);
    const slider = new ValueSlider();
    const text = new ValueString();
    [checkbox, color, number, select, slider, text].forEach((value) =>
      watch<never>(value as unknown as Value<never>),
    );
    edit(checkbox.domElement, "change", { checked: true });
    edit(color.domElement, "input", { value: "#000000" });
    edit(number.domElement, "change", { valueAsNumber: 20 });
    edit(number.domElement, "change", { valueAsNumber: Number.NaN });
    edit(select.domElement, "change", { value: "b" });
    edit(slider.domElement, "input", { valueAsNumber: 0.5 });
    edit(text.domElement, "input", { value: "hi" });
    expect(seen).toEqual([true, "#000000", 10, 10, "b", 0.5, "hi"]);
    expect([
      checkbox.getValue(),
      color.getValue(),
      number.getValue(),
      select.getValue(),
      slider.getValue(),
      text.getValue(),
    ]).toEqual([true, "#000000", 10, "b", 0.5, "hi"]);
  });

  it("converts assigned values", () => {
    expect(new ValueColor("red").setValue("blue").getValue()).toBe("blue");
    expect(new ValueSelect().getValue()).toBe("");
    expect(new ValueSelect(["a", "b"], "b").getValue()).toBe("b");
    expect(new ValueSelect(["a"]).setValue("z").getValue()).toBe("z");
    expect(new ValueSlider().step().step(1000).getValue()).toBe(1);
    expect(new ValueNumber().addDragHandler().dragEnabled).toBe(true);
    expect(new ValueString().setValue("s").getValue()).toBe("s");
  });

  it("writes text, hides and clicks", () => {
    const value = new Value(1);
    expect(value.setValue(2).domElement.textContent).toBe("2");
    expect(value.hide().domElement.hidden).toBe(true);
    expect(value.show().domElement.hidden).toBe(false);
    const clicked = vi.fn();
    const button = new ValueButton("Go", clicked);
    edit(button.domElement, "click");
    new ValueButton().click();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("debounces only when a delay is given", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const value = new Value(0);
    value.debounce(fn)("now");
    const late = value.debounce(fn, 10);
    late("first");
    late("second");
    vi.advanceTimersByTime(10);
    expect(fn.mock.calls).toEqual([["now"], ["second"]]);
  });
});

describe("inspector elements", () => {
  it("creates document elements when a document exists", () => {
    vi.stubGlobal("document", {
      createElement: (tag: string) => ({ tag, className: "" }),
    });
    expect(createInspectorElement("div")).toEqual({
      tag: "div",
      className: "",
    });
    expect(createInspectorElement("span", "c").className).toBe("c");
  });

  it("formats text helpers", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536, -1)).toBe("2 KB");
    expect(getText({ textContent: null as unknown as string })).toBe("");
    expect(info("a").textContent).toBe("a");
    expect(info("a", "b").textContent).toBe("a: b");
    expect(splitCamelCase("camelCase")).toBe("camel Case");
    expect(splitPath("/a//b")).toEqual(["a", "b"]);
    const element = createInspectorElement("div");
    element.setAttribute("id", "x");
    expect(element).toHaveProperty("tagName", "DIV");
  });

  it("draws a graph with and without a 2D context", () => {
    const graph = new Graph();
    const line = graph.addLine("a");
    graph.addLine("b");
    graph.maxSamples = 2;
    graph.addPoint(line, Number.NaN);
    graph.resize(0, 0);
    expect([graph.width, graph.height]).toEqual([1, 1]);
    expect(graph.domElement.textContent).toBe("a:0.00 b:0.00");
    const points: number[][] = [];
    Object.assign(graph.domElement, {
      getContext: () => ({
        clearRect() {},
        beginPath() {},
        moveTo: (x: number, y: number) => points.push([x, y]),
        lineTo: (x: number, y: number) => points.push([x, y]),
        stroke() {},
      }),
    });
    graph.resize(11, 10);
    expect(points).toEqual([
      [11, 10],
      [10, 10],
    ]);
    graph.addPoint(line, 4);
    graph.addPoint(line, -1);
    graph.resetLimit();
    points.length = 0;
    graph.update();
    expect(points).toEqual([
      [0, 0],
      [11, 10],
    ]);
    graph.dispose();
    expect(graph.lines).toHaveLength(0);
  });

  it("collapses, values and clicks items in a list", () => {
    const item = new Item("root", 1);
    const child = new Item();
    const clicked = vi.fn();
    item.onItemClick(clicked).add(child);
    item.remove(new Item()).toggle();
    expect(item.collapsed).toBe(false);
    item.setCollapsible(true);
    expect(item.domElement.className).toBe("inspector-item expanded");
    item.toggle();
    expect(item.domElement.className).toBe("inspector-item collapsed");
    item.close();
    item.remove(child);
    expect(item.setValue(2).getValue()).toBe(2);
    expect(item.domElement.textContent).toBe("root: 2");
    expect(item.hide().visible).toBe(false);
    expect(item.show().domElement.hidden).toBe(false);
    edit(
      (item.domElement as unknown as { children: EventTarget[] }).children[0],
      "click",
    );
    expect(clicked).toHaveBeenCalledWith(item);
    const list = new List();
    list.add(item).remove(child).remove(item);
    expect(list.items).toHaveLength(0);
    expect(list.setGridStyle().columns).toBe(2);
    expect(list.setGridStyle(0).columns).toBe(1);
    expect(list.setViewMode("grid").domElement.className).toContain("grid");
    expect(list.setViewMode("list").domElement.className).toBe(
      "inspector-list",
    );
  });
});

describe("inspector tabs", () => {
  it("names a tab after its id and tracks state", () => {
    expect(new Tab().name).toBe("tab");
    const tab = new Tab({ id: "x" });
    expect(tab.name).toBe("x");
    tab.init("host");
    expect(tab.inspector).toBe("host");
    tab.hide();
    expect(tab.domElement.hidden).toBe(true);
    tab.show();
    tab.hideBuiltin();
    expect(tab.builtinVisible).toBe(false);
    tab.showBuiltin();
    tab.update();
    expect(tab.builtinVisible).toBe(true);
  });

  it("reuses parameter groups", () => {
    const tab = new Parameters();
    expect(tab.createGroup("a")).toBe(tab.createGroup("a"));
  });

  it("ignores stored toggles that are not boolean", () => {
    setItem("fourjs-inspector-ext-enabled:bad", "yes");
    setItem("fourjs-inspector-ext-enabled:good", false);
    const settings = new Settings();
    expect([...settings.activeExtensions]).toEqual([["good", false]]);
  });

  it("coalesces, filters and caps console messages", () => {
    const console = new Console();
    console.setActive(true);
    console.addMessage("info", "a");
    console.addMessage("info", "a");
    console.addMessage("warn", "a");
    expect(console.copyAll()).toBe("[info] a (x2)\n[warn] a");
    expect(console.unreadWarnings).toBe(0);
    console.setActive(false);
    console.enabledLevels.warn = false;
    for (let index = 0; index < 200; index++) {
      console.addMessage("warn", "n" + index);
    }
    console.addMessage("error", "boom");
    expect(console.messages).toHaveLength(200);
    expect(console.copyAll()).toBe("[error] boom");
    expect([console.unreadWarnings, console.unreadErrors]).toEqual([200, 1]);
    console.filterText = "nothing";
    expect(console.applyFilters()).toEqual([]);
    expect(console.buildHeader().textContent).toBe("Console (200)");
  });

  it("restores a saved viewer node and draws its source", () => {
    setItem("fourjs-inspector-viewer-last", {
      viewMode: "node",
      selectedNodeId: "t",
    });
    const viewer = new Viewer();
    expect(viewer.selectedNodeId).toBe("t");
    setItem("fourjs-inspector-viewer-last", { viewMode: "node" });
    expect(new Viewer().viewMode).toBe("list");
    const source = Object.assign(new EventTarget(), {
      name: "source",
    }) as unknown as PreviewData["source"];
    viewer.addNodeItem("t", { source, width: 4, height: 2 });
    expect(viewer.domElement.textContent).toContain("t (4 × 2)");
    const seen: string[] = [];
    (source as unknown as EventTarget).addEventListener("wheel", (event) => {
      seen.push(event.type);
      event.preventDefault();
    });
    const wheel = new Event("wheel", { cancelable: true });
    viewer.forwardEvent(wheel);
    expect(seen).toEqual(["wheel"]);
    expect(wheel.defaultPrevented).toBe(true);
    const move = new Event("pointermove", { cancelable: true });
    viewer.forwardEvent(move);
    expect(move.defaultPrevented).toBe(false);
    viewer.forwardEvent("not an event");
    viewer.addNodeItem("t", { source: { width: 1 } });
    viewer.forwardEvent(new Event("wheel"));
    viewer.addNodeItem("t");
    viewer.showListView();
    viewer.forwardEvent(new Event("wheel"));
    expect(seen).toHaveLength(1);
    expect(viewer.getFolder("f")).toBe(viewer.getFolder("f"));
    viewer.startSplitMode();
    expect(viewer.updateSplitButtonsState()).toBe(true);
    viewer.stopSplitMode();
    viewer.saveLastView();
    viewer.hide();
    viewer.update();
    viewer.setActive(true);
    viewer.update();
    viewer.dispose();
    expect(viewer.nodes.size).toBe(0);
  });

  it("draws only when the preview has a context", () => {
    const drawn: unknown[] = [];
    let context: object | null = null;
    vi.stubGlobal("document", {
      createElement: () =>
        Object.assign(new EventTarget(), {
          className: "",
          textContent: "",
          hidden: false,
          width: 128,
          height: 128,
          style: {},
          setAttribute() {},
          appendChild() {},
          getContext: () => context,
        }),
    });
    setItem("fourjs-inspector-viewer-last", null);
    const viewer = new Viewer();
    const source = {} as never;
    viewer.showNodeView("n");
    viewer.addNodeItem("n", { source });
    expect(drawn).toHaveLength(0);
    context = {
      clearRect() {},
      drawImage: (value: unknown) => drawn.push(value),
    };
    viewer.addNodeItem("n", { source, width: 8, height: 4 });
    expect(drawn).toEqual([source]);
  });
});

describe("Profiler", () => {
  it("restores the tab order and active tab after registration in a different order", () => {
    useBrowserElements();
    const key = "fourjs-profiler-layout";
    try {
      const original = new Profiler();
      original
        .addTab(new Tab({ id: "b", name: "Second" }))
        .addTab(new Tab({ id: "a", name: "First" }));
      original.setActiveTab("b");
      original.saveLayout();

      const restored = new Profiler();
      restored
        .addTab(new Tab({ id: "a", name: "First" }))
        .addTab(new Tab({ id: "b", name: "Second" }))
        .addTab(new Tab({ id: "c", name: "New" }));
      restored.loadLayout();
      restored.restoreDetachedTabs();

      expect([...restored.tabs.keys()]).toEqual(["b", "a", "c"]);
      const buttons = Array.from(restored.domElement.children[0].children);
      expect(buttons.map((button) => button.textContent)).toEqual([
        "Second",
        "First",
        "New",
      ]);
      expect(
        buttons.map((button) => button.getAttribute("aria-pressed")),
      ).toEqual(["true", "false", "false"]);
      expect(restored.activeTabId).toBe("b");
    } finally {
      setItem(key, null);
    }
  });

  it.each([
    ["detached object", '{"detached":{}}'],
    ["null layout", "null"],
    ["wrong field types", '{"position":"center","width":"300","detached":"a"}'],
    ["negative or non-finite dimensions", '{"width":-1,"height":1e400}'],
    ["invalid JSON", "not JSON"],
  ])("keeps the default layout for %s", (_case, raw) => {
    useBrowserElements();
    const key = "fourjs-profiler-layout";
    let stored: string | null = null;
    vi.stubGlobal("localStorage", {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    });
    setItem(key, null);
    stored = raw;
    try {
      const profiler = new Profiler().addTab(new Tab({ id: "a" }));
      profiler.loadLayout();
      profiler.restoreDetachedTabs();
      expect(profiler.position).toBe("bottom");
      expect(profiler.getSize()).toEqual({ width: 480, height: 260 });
      expect(profiler.detachedWindows.size).toBe(0);
      expect(profiler.activeTabId).toBe("a");
    } finally {
      setItem(key, null);
    }
  });

  it("keeps one active tab while tabs come and go", () => {
    const profiler = new Profiler();
    const first = new Tab({ id: "a" });
    const hidden = new Tab({ id: "b", isBuiltin: true });
    hidden.hideBuiltin();
    profiler.addTab(first).addTab(hidden).addTab(first);
    expect(profiler.activeTabId).toBe("a");
    profiler.addTab(new Tab({ id: "a", name: "again" }));
    expect(profiler.activeTabId).toBe("a");
    expect(profiler.removeTab("none")).toBe(false);
    profiler.removeTab("a");
    profiler.removeTab("b");
    expect(profiler.activeTabId).toBeNull();
    profiler.setupShell();
    profiler.dispose();
    expect(profiler.tabs.size).toBe(0);
  });

  it("applies a restored layout to the element", () => {
    const profiler = new Profiler();
    setItem("fourjs-profiler-layout", {
      position: "right",
      width: 300,
      height: 200,
      detached: ["a", "missing"],
    });
    profiler.addTab(new Tab({ id: "a" }));
    profiler.loadLayout();
    profiler.restoreDetachedTabs();
    expect(profiler.isVertical()).toBe(true);
    expect(profiler.domElement.style.width).toBe("300px");
    expect(profiler.domElement.style.height).toBe("200px");
    expect([...profiler.detachedWindows.keys()]).toEqual(["a"]);
    expect(profiler.reattachTab("a")).toBe(true);
    profiler.saveLayout();
    expect(getItem("fourjs-profiler-layout")).toMatchObject({ detached: [] });
  });

  it("restores known tabs from mixed layout entries and leaves new tabs in order", () => {
    const key = "fourjs-profiler-layout";
    useBrowserElements();
    const profiler = new Profiler();
    profiler.addTab(new Tab({ id: "active" })).addTab(new Tab({ id: "saved" }));
    profiler.tabs.set("direct", new Tab({ id: "direct" }));
    setItem(key, {
      position: "left",
      tabOrder: [8, "missing", "direct", "saved", "saved"],
      activeTabId: "missing",
      detached: [8, "saved"],
    });
    try {
      profiler.loadLayout();
      profiler.restoreDetachedTabs();
      expect(profiler.position).toBe("left");
      expect([...profiler.tabs.keys()]).toEqual(["direct", "saved", "active"]);
      expect(profiler.activeTabId).toBe("active");
      expect([...profiler.detachedWindows.keys()]).toEqual(["saved"]);
    } finally {
      setItem(key, null);
    }
  });

  it("keeps defaults for an empty or absent layout", () => {
    const profiler = new Profiler();
    setItem("fourjs-profiler-layout", {});
    profiler.loadLayout();
    profiler.restoreDetachedTabs();
    setItem("fourjs-profiler-layout", null);
    profiler.loadLayout();
    profiler.restoreDetachedTabs();
    expect(profiler.getSize()).toEqual({ width: 480, height: 260 });
  });

  it("toggles dock, size and visibility", () => {
    const profiler = new Profiler();
    profiler.togglePosition();
    expect(profiler.position).toBe("right");
    profiler.togglePosition();
    profiler.setPosition("left");
    profiler.togglePosition();
    expect(profiler.position).toBe("bottom");
    profiler.toggleMaximize();
    profiler.updatePanelSize();
    profiler.toggleMaximize();
    expect(profiler.getSize()).toEqual({ width: 480, height: 260 });
    profiler.togglePanel();
    profiler.hide();
    profiler.show();
    profiler.setHorizontalAlign("left");
    profiler.setVerticalAlign("top");
    expect(profiler.domElement.style.alignSelf).toBe("start");
    expect(profiler.domElement.style.justifySelf).toBe("start");
    const win = profiler.createPreviewWindow();
    const other = profiler.createPreviewWindow("o");
    profiler.bringWindowToFront(win);
    expect(win.zIndex).toBeGreaterThan(other.zIndex);
    profiler.setupDetachedWindowDrag(win);
    profiler.setupDetachedWindowResize(win);
    profiler.setupResizing();
    profiler.setupTabDragAndDrop();
    expect(profiler.detachTab("none")).toBeNull();
    expect(profiler.checkHeaderScroll()).toBe(false);
    expect(
      profiler.constrainWindowToBounds({ x: -1, y: -1, width: 0, height: 0 }),
    ).toEqual({ x: 0, y: 0, width: 120, height: 80 });
  });

  it("reads the viewport width when the host has one", () => {
    const profiler = new Profiler();
    profiler.setupOrientationListener();
    expect(profiler.isMobile()).toBe(false);
    expect(profiler.isSmallScreen()).toBe(false);
    vi.stubGlobal("innerWidth", 500);
    profiler.setupWindowResizeListener();
    expect(profiler.isMobile()).toBe(true);
    expect(profiler.isSmallScreen()).toBe(true);
  });
});

describe("Inspector and Extension", () => {
  it("applies stored extension toggles to new subscribers", () => {
    const inspector = new Inspector();
    inspector.setActiveExtension("none", true);
    const seen: boolean[] = [];
    inspector.onExtension("e", (active) => seen.push(active));
    inspector.onExtension("e", () => {});
    inspector.setActiveExtension("e", false);
    inspector.onExtension("e", (active) => seen.push(active));
    expect(seen).toEqual([false, false]);
    inspector.setVisible(false);
    expect(inspector.getVisible()).toBe(false);
    inspector.setVisible(true);
    inspector.resolveFrame(-1);
    inspector.resolveFrame();
    for (let index = 0; index < 60; index++) inspector.resolveFrame(10);
    expect(inspector.getAverageDeltaTime()).toBe(10);
    inspector.resolveConsoleOnce("info", "once");
    inspector.resolveConsoleOnce("info", "once");
    expect(inspector.consoleTab.messages).toHaveLength(1);
    inspector.resolveStats({ fps: 1 });
    inspector.updateCycle();
    expect(inspector.getStatsData()).toEqual({ fps: 1 });
    expect(inspector.getNodes()).toEqual([]);
    inspector.dispose();
    expect(inspector.getAverageDeltaTime()).toBe(0);
  });

  it("saves and restores extension state", () => {
    const first = new Extension();
    expect(first.name).toBe("Extension");
    first.state = { a: 1 };
    first.save();
    const second = new Extension();
    second.init("host");
    expect(second.state).toEqual({ a: 1 });
    second.deserialize(null);
    second.onLayoutChange();
    second.onOrientationChange();
    expect(second.serialize()).toEqual({ a: 1 });
    const fresh = new Extension("fresh");
    fresh.init("host");
    expect(fresh.state).toEqual({});
    fresh.dispose();
    expect(fresh.inspector).toBeNull();
  });
});

describe("inspector storage", () => {
  it("reads through the browser store and survives a failing one", () => {
    const store = new Map<string, string>([["plain", "not json"]]);
    vi.stubGlobal("document", {});
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    expect(getItem("plain")).toBe("not json");
    store.set("undef", "undefined");
    expect(getItem("undef")).toBeNull();
    expect(getItem("undef", 3)).toBe(3);
    setItem("saved", 1);
    store.set("saved", "2");
    expect(getItem("saved")).toBe(2);
    setItem("skipped", undefined);
    expect(store.has("skipped")).toBe(false);
    vi.stubGlobal("localStorage", {});
    expect(getItem("absent-key")).toBeNull();
    setItem("memory-only", 4);
    expect(getItem("memory-only")).toBe(4);
  });
});

describe("RendererInspector", () => {
  it("tracks nested passes, timestamps and a rolling history", () => {
    const inspector = new RendererInspector();
    expect(inspector.isAvailable()).toBe(true);
    inspector.inspect("renderer");
    inspector.begin();
    inspector.beginRender();
    expect(inspector.getParent()).toBeNull();
    inspector.beginRender("shadow");
    inspector.beginCompute();
    expect(inspector.getParent()?.name).toBe("shadow");
    inspector.resolveTimestamp("shadow", 2);
    expect(inspector.getParent()?.durationMs).toBe(2);
    inspector.finishCompute();
    inspector.finishRender("shadow");
    inspector.beginRender("shadow");
    inspector.finishRender("shadow");
    inspector.finishRender();
    inspector.resolveTimestamp("render", 5);
    inspector.resolveTimestamp("unknown", 1);
    expect(inspector.getPrimaryPass()).toMatchObject({ durationMs: 5 });
    expect(inspector.resolveFrame(Number.NaN)).toBe(0);
    expect(inspector.resolveFrame()).toBeCloseTo(60, 2);
    const frame = inspector.finish();
    expect(inspector.getFrame(0)).toBe(frame);
    expect(inspector.getFrameById(frame.id)).toBe(frame);
    for (let index = 0; index < 500; index++) inspector.addFrame(frame);
    expect(inspector.frames).toHaveLength(500);
    inspector.updateTabs();
    inspector.dispose();
    expect(inspector.frames).toHaveLength(0);
  });
});

type PreviewData = NonNullable<globalThis.Parameters<Viewer["addNodeItem"]>[1]>;

describe("headless elements and restricted storage", () => {
  it("handles removed text, absent attributes and unknown children", () => {
    const element = createInspectorElement("div");
    const child = createInspectorElement("span");
    child.textContent = "c";
    element.textContent = null as unknown as string;
    element.appendChild(child);
    element.removeChild(createInspectorElement("span"));
    expect(element.textContent).toBe("c");
    element.setAttribute("role", "row");
    const headless = element as unknown as {
      getAttribute(name: string): string | null;
    };
    expect(headless.getAttribute("role")).toBe("row");
    expect(headless.getAttribute("id")).toBeNull();
  });

  it("keeps an item that cannot collapse unmarked when closed", () => {
    const item = new Item("a");
    item.close();
    expect(item.domElement.className).toBe("inspector-item");
  });

  it("forwards preview events to the selected source", () => {
    const viewer = new Viewer();
    const preview = (
      viewer.domElement as unknown as { children: EventTarget[] }
    ).children[2];
    const event = new Event("wheel");
    preview.dispatchEvent(event);
    expect(viewer.lastEvent).toBe(event);
  });

  it("lists browser keys and tolerates a store that refuses access", () => {
    vi.stubGlobal("document", {});
    vi.stubGlobal("localStorage", {
      length: 2,
      key: (index: number) => (index ? null : "keys:browser"),
      getItem: () => null,
      setItem() {},
    });
    expect(storageKeys("keys:")).toEqual(["keys:browser"]);
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem() {},
    });
    expect(storageKeys("keys:")).toEqual([]);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("denied");
      },
    });
    setItem("denied", 1);
    expect(getItem("denied")).toBe(1);
  });
});

describe("viewer list", () => {
  it("opens a node from its list button", () => {
    const viewer = new Viewer();
    viewer.showListView();
    viewer.addNodeItem("map");
    const list = (
      viewer.domElement as unknown as {
        children: { children: EventTarget[] }[];
      }
    ).children[0];
    edit(list.children[0], "click");
    expect(viewer.selectedNodeId).toBe("map");
    expect(viewer.viewMode).toBe("node");
  });
});

describe("public inspector collections", () => {
  it("filters a message that was added to the list directly", () => {
    const console = new Console();
    console.messages.push({ level: "info", message: "direct", count: 1 });
    expect(console.copyAll()).toBe("[info] direct");
  });

  it("activates and removes a tab that was added to the map directly", () => {
    const profiler = new Profiler();
    profiler.tabs.set("x", new Tab({ id: "x" }));
    profiler.setActiveTab("x");
    expect(profiler.activeTabId).toBe("x");
    expect(profiler.removeTab("x")).toBe(true);
    expect(profiler.tabs.size).toBe(0);
  });
});
