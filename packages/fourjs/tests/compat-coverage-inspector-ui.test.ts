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
import {
  createInspectorElement,
  formatBytes,
  getText,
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
    expect(profiler.domElement.style.alignSelf).toBe("top-left");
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
