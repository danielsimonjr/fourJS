import { describe, expect, it, vi } from "vitest";
import { geometryMemoryBytes } from "@fourjs/geometry";
import { RenderTarget, textureMemoryBytes } from "@fourjs/render";
import { getItem, setItem } from "../src/compat/addons/inspector/Storage.js";
import { Extension } from "../src/compat/addons/inspector/Extension.js";
import { RendererInspector } from "../src/compat/addons/inspector/RendererInspector.js";
import {
  Inspector,
  getItem as inspectorGetItem,
  setItem as inspectorSetItem,
} from "../src/compat/addons/inspector/Inspector.js";
import {
  createValueSpan,
  formatBytes,
  getText,
  info,
  setText,
  splitCamelCase,
  splitPath,
} from "../src/compat/addons/inspector/ui/utils.js";
import { Style } from "../src/compat/addons/inspector/ui/Style.js";
import { Item } from "../src/compat/addons/inspector/ui/Item.js";
import { List } from "../src/compat/addons/inspector/ui/List.js";
import { Graph } from "../src/compat/addons/inspector/ui/Graph.js";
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
import { Tab } from "../src/compat/addons/inspector/ui/Tab.js";
import { Profiler } from "../src/compat/addons/inspector/ui/Profiler.js";
import { Console } from "../src/compat/addons/inspector/tabs/Console.js";
import { Memory } from "../src/compat/addons/inspector/tabs/Memory.js";
import { Parameters } from "../src/compat/addons/inspector/tabs/Parameters.js";
import { Performance } from "../src/compat/addons/inspector/tabs/Performance.js";
import { Settings } from "../src/compat/addons/inspector/tabs/Settings.js";
import { Timeline } from "../src/compat/addons/inspector/tabs/Timeline.js";
import { Viewer } from "../src/compat/addons/inspector/tabs/Viewer.js";

describe("compat inspector core, ui/*, and tabs/* (19 routes)", () => {
  it("keeps settings readable when the browser rejects storage operations", () => {
    const storage = new Map([["blocked-write", JSON.stringify("persisted")]]);
    const get = vi.fn((key) => storage.get(key) ?? null);
    const set = vi.fn((key, value) => storage.set(key, value));
    vi.stubGlobal("document", {});
    vi.stubGlobal("localStorage", { getItem: get, setItem: set });
    try {
      set.mockImplementationOnce(() => {
        throw new Error("Quota exceeded");
      });
      setItem("blocked-write", "current");
      expect(getItem("blocked-write")).toBe("current");

      setItem("blocked-write", "recovered");
      expect(JSON.parse(storage.get("blocked-write"))).toBe("recovered");
      get.mockImplementationOnce(() => {
        throw new Error("Access denied");
      });
      expect(getItem("blocked-write")).toBe("recovered");
      storage.delete("blocked-write");
      expect(getItem("blocked-write", "default")).toBe("default");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps nested render and compute parents separate from finished siblings", () => {
    const inspector = new RendererInspector();
    inspector.begin();
    inspector.beginRender("first");
    inspector.finishRender("first");
    inspector.beginRender("second");
    inspector.beginCompute("nested");
    expect(inspector.getParent()?.name).toBe("second");
    inspector.finishCompute("nested");
    expect(inspector.getParent()).toBeNull();
    inspector.finishRender("second");
    expect(inspector.getPrimaryPass()?.name).toBe("first");

    inspector.begin();
    expect(inspector.getPrimaryPass()).toBeNull();
    expect(inspector.getParent()).toBeNull();
  });

  it("exercises Storage, ui/utils, Style, Item, List, Graph, and Values", () => {
    setItem("test-key", { a: 1 });
    expect(getItem("test-key")).toEqual({ a: 1 });
    inspectorSetItem("test-key-2", "hello");
    expect(inspectorGetItem("test-key-2")).toBe("hello");
    expect(getItem("missing-key", "fallback")).toBe("fallback");

    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
    expect(splitCamelCase("ShadowMapSize")).toBe("Shadow Map Size");
    expect(splitPath("scene/hero/helmet")).toEqual(["scene", "hero", "helmet"]);
    const span = createValueSpan("42");
    setText(span, "99");
    expect(getText(span)).toBe("99");
    expect(info("Draw calls", "12").textContent).toContain("12");

    Style.init();
    Style.init();

    // Exercise browser document + localStorage branches cleanly
    const origDoc = globalThis.document;
    const origLs = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const store = new Map();
    const appended = [];
    try {
      globalThis.document = {
        head: { appendChild: (el) => appended.push(el) },
        createElement: (tag) => ({
          tagName: tag.toUpperCase(),
          className: "",
          textContent: "",
          style: {},
          hidden: false,
          children: [],
          setAttribute() {},
          appendChild(c) {
            return c;
          },
          removeChild(c) {
            return c;
          },
        }),
      };
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
          getItem: (k) => store.get(k) ?? null,
          setItem: (k, v) => store.set(k, v),
        },
      });
      Style.init();
      Style.init();
      expect(appended.length).toBe(1);
      setItem("browser-key", { ok: true });
      expect(getItem("browser-key")).toEqual({ ok: true });
      store.set("raw-key", "not-json{");
      expect(getItem("raw-key")).toBe("not-json{");
      expect(createValueSpan("dom").tagName).toBe("SPAN");
    } finally {
      if (origDoc === undefined) delete globalThis.document;
      else globalThis.document = origDoc;
      if (origLs) Object.defineProperty(globalThis, "localStorage", origLs);
    }

    const rootItem = new Item("Root", "0");
    const childItem = new Item("Child", "1");
    rootItem.add(childItem);
    rootItem.setCollapsible(true);
    rootItem.updateToggler();
    rootItem.toggle();
    rootItem.close();
    rootItem.hide();
    rootItem.show();
    rootItem.setValue("2");
    expect(rootItem.getValue()).toBe("2");
    const clicked = vi.fn();
    rootItem.onItemClick(clicked);
    rootItem.triggerClick();
    expect(clicked).toHaveBeenCalledTimes(1);
    rootItem.remove(childItem);

    const list = new List("Items");
    list.setGridStyle(2);
    list.setViewMode("grid");
    list.add(rootItem);
    list.remove(rootItem);

    const graph = new Graph();
    const line = graph.addLine("fps", "#39769c");
    graph.addPoint(line, 60);
    graph.addPoint(line, 58);
    graph.resize(320, 120);
    graph.draw();
    graph.update();
    graph.resetLimit();
    graph.dispose();

    const baseVal = new Value("v");
    const onChange = vi.fn();
    baseVal.onChange(onChange);
    baseVal.setValue("x");
    expect(baseVal.getValue()).toBe("x");
    baseVal.dispatchChange();
    expect(onChange).toHaveBeenCalledWith("x");
    baseVal.hide();
    baseVal.show();
    const debounced = baseVal.debounce(onChange, 0);
    debounced("y");

    const btn = new ValueButton("Run", onChange);
    btn.click();
    const chk = new ValueCheckbox(true);
    chk.setValue(false);
    expect(chk.getValue()).toBe(false);
    const col = new ValueColor("#ff0000");
    col.setValue("#00ff00");
    expect(col.getValue()).toBe("#00ff00");
    const num = new ValueNumber(10, 0, 100, 1);
    num.addDragHandler();
    num.setValue(42);
    expect(num.getValue()).toBe(42);
    const sel = new ValueSelect(["a", "b"], "a");
    sel.setValue("b");
    expect(sel.getValue()).toBe("b");
    const sld = new ValueSlider(5, 0, 10, 0.5);
    sld.step(1);
    sld.setValue(7.5);
    expect(sld.getValue()).toBe(7.5);
    const str = new ValueString("init");
    str.setValue("next");
    expect(str.getValue()).toBe("next");
  });

  it("exercises Tab, Profiler, Extension, RendererInspector, and Inspector", () => {
    const inspector = new Inspector();
    expect(inspector.domElement).toBeDefined();
    inspector.show();
    expect(inspector.getVisible()).toBe(true);
    inspector.hide();
    expect(inspector.getVisible()).toBe(false);
    inspector.setVisible(true);
    inspector.setHorizontalAlign("right");
    inspector.setVerticalAlign("bottom");
    expect(inspector.isVertical()).toBe(false);
    expect(inspector.getSize().width).toBeGreaterThan(0);

    const customTab = new Tab({ id: "custom", name: "Custom" });
    customTab.init(inspector);
    expect(customTab.inspector).toBe(inspector);
    customTab.setActive(true);
    expect(customTab.isActive()).toBe(true);
    customTab.show();
    customTab.hide();
    customTab.showBuiltin();
    customTab.hideBuiltin();
    customTab.update();

    inspector.addTab(customTab);
    inspector.setActiveTab("custom");
    inspector.updateTabs();

    const params = inspector.createParameters("Scene");
    expect(params).toBeDefined();

    const ext = new Extension("demo-ext");
    ext.init(inspector);
    ext.onLayoutChange();
    ext.onOrientationChange();
    ext.deserialize(ext.serialize());
    ext.save();
    inspector.onExtension("demo-ext", () => {});
    inspector.setActiveExtension("demo-ext", true);

    inspector.setRenderer({ info: { render: { calls: 3, triangles: 120 } } });
    inspector.resolveFrame(16.6);
    inspector.resolveStats({
      drawCalls: 3,
      triangles: 120,
      cpuFrameTime: 0.004,
    });
    inspector.resolveConsole("info", "frame ok");
    inspector.resolveConsoleOnce("warn", "once");
    inspector.resolveConsoleOnce("warn", "once");
    inspector.updateCycle();
    expect(inspector.getAverageDeltaTime()).toBeGreaterThan(0);
    expect(inspector.getStatsData()).toBeDefined();
    expect(Array.isArray(inspector.getNodes())).toBe(true);

    const ri = new RendererInspector();
    expect(ri.isAvailable()).toBe(true);
    ri.begin();
    ri.beginRender("main");
    ri.finishRender("main");
    ri.beginCompute("particles");
    ri.finishCompute("particles");
    const recorded = ri.finish();
    expect(ri.getFrame(0)).toBe(recorded);
    const f = ri.addFrame({ id: 2, fps: 60, calls: [] });
    expect(ri.getFrame(1)).toBe(f);
    expect(ri.getFrameById(2)).toBe(f);
    expect(ri.getParent()).toBeNull();
    expect(ri.getPrimaryPass()?.name).toBe("main");
    ri.inspect({});
    ri.resolveFrame(16);
    ri.resolveTimestamp("pass", 0.5);
    ri.updateTabs();
    ri.dispose();

    const profiler = new Profiler();
    profiler.setupShell();
    profiler.addBuiltinTab(customTab);
    profiler.addTab(customTab);
    profiler.setActiveTab("custom");
    profiler.setPosition("bottom");
    profiler.setHorizontalAlign("left");
    profiler.setVerticalAlign("top");
    profiler.togglePosition();
    profiler.toggleMaximize();
    profiler.togglePanel();
    profiler.updatePanelSize();
    profiler.updateWidgetPosition();
    profiler.checkHeaderScroll();
    profiler.constrainWindowToBounds({ x: 10, y: 10, width: 200, height: 150 });
    const win = profiler.createDetachedWindow(customTab);
    profiler.bringWindowToFront(win);
    profiler.createPreviewWindow("preview");
    profiler.detachTab("custom");
    profiler.reattachTab("custom");
    profiler.saveLayout();
    profiler.loadLayout();
    profiler.restoreDetachedTabs();
    profiler.notifyLayoutChange();
    profiler.detectMobile();
    expect(typeof profiler.isMobile()).toBe("boolean");
    expect(typeof profiler.isSmallScreen()).toBe("boolean");
    expect(typeof profiler.isVertical()).toBe("boolean");
    expect(profiler.getSize().width).toBeGreaterThan(0);
    profiler.setupDetachedWindowDrag(win);
    profiler.setupDetachedWindowResize(win);
    profiler.setupOrientationListener();
    profiler.setupResizing();
    profiler.setupTabDragAndDrop();
    profiler.setupWindowResizeListener();
    profiler.show();
    profiler.hide();
    profiler.removeTab("custom");
    profiler.dispose();

    inspector.removeTab("custom");
    ext.dispose();
    customTab.dispose();
    inspector.dispose();
  });

  it("exercises all 7 inspector tabs: Console, Memory, Parameters, Performance, Settings, Timeline, and Viewer", () => {
    const inspector = new Inspector();

    const consoleTab = new Console();
    consoleTab.buildHeader();
    consoleTab.addMessage("info", "hello");
    consoleTab.addMessage("warn", "careful");
    consoleTab.addMessage("error", "boom");
    consoleTab.applyFilters();
    consoleTab.updateBadges();
    expect(consoleTab.copyAll()).toContain("hello");
    consoleTab.clearUnread();
    consoleTab.setActive(true);

    const memoryTab = new Memory();
    memoryTab.updateGraph();
    memoryTab.updateText();

    const paramsTab = new Parameters();
    const grp = paramsTab.createGroup("Lighting");
    expect(grp).toBeDefined();

    const perfTab = new Performance();
    perfTab.resolveStats({ fps: 60, cpuMs: 2.5, gpuMs: 1.8 });
    perfTab.addNotInUse("unused-buffer");
    perfTab.updateNotInUse();
    perfTab.updateGraph();
    perfTab.updateText();

    const settingsTab = new Settings();
    settingsTab.init(inspector);
    settingsTab.setActiveExtension("color-grading", true);

    const timelineTab = new Timeline();
    timelineTab.init(inspector);
    timelineTab.buildHeader();
    timelineTab.buildUI();
    timelineTab.setRenderer({});
    timelineTab.startRecording();
    timelineTab.toggleRecording();
    timelineTab.stopRecording();
    timelineTab.setActive(true);
    const blk = timelineTab.createBlock({
      method: "render",
      drawCalls: 4,
      triangles: 200,
      instances: 1,
    });
    expect(blk).toBeDefined();
    timelineTab.renderSlider();
    timelineTab.renderTimelineTrack();
    timelineTab.updateVisibleBlocks();
    timelineTab.clearActiveBlocks();
    timelineTab.selectFrame(0);
    expect(timelineTab.getColorForMethod("render")).toBeTruthy();
    expect(timelineTab.getCallDetail({ method: "render" })).toContain("render");
    expect(timelineTab.formatDetails({ calls: 4 })).toContain("4");
    expect(
      timelineTab.getRenderTargetDetails({ width: 512, height: 512 }),
    ).toContain("512");
    expect(timelineTab.getTextureFilterName(1006)).toBeTruthy();
    expect(timelineTab.getTextureName({ name: "albedo" })).toBe("albedo");
    expect(timelineTab.getTextureWrapName(1000)).toBeTruthy();
    expect(timelineTab.resolveIndirectTriangles({ triangles: 12 })).toBe(12);
    expect(timelineTab.exportData()).toBeDefined();
    timelineTab.clear();

    const viewerTab = new Viewer();
    viewerTab.init(inspector);
    viewerTab.setActive(true);
    expect(viewerTab.isActive()).toBe(true);
    viewerTab.addNodeItem("albedo", { width: 64, height: 64 });
    expect(viewerTab.getFolder("textures")).toBeDefined();
    expect(viewerTab.getCanvasDataByNode("albedo")).toBeDefined();
    viewerTab.setViewMode("list");
    viewerTab.showListView();
    viewerTab.showNodeView("albedo");
    viewerTab.startSplitMode();
    viewerTab.updateSplitButtonsState();
    viewerTab.stopSplitMode();
    viewerTab.setupEventForwarding();
    viewerTab.forwardEvent({ type: "pointermove" });
    viewerTab.saveLastView();
    viewerTab.update();
    viewerTab.hide();
    viewerTab.dispose();

    inspector.dispose();
  });
});

class InspectorTestElement extends EventTarget {
  children = [];
  style = {};
  hidden = false;
  attributes = new Map();
  #text = "";
  strokes = [];
  #path = [];

  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
  }

  set textContent(value) {
    this.#text = value;
    this.children.length = 0;
  }

  get textContent() {
    return (
      this.#text + this.children.map((child) => child.textContent).join("")
    );
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index < 0) throw new Error("Element is not a child");
    this.children.splice(index, 1);
    return child;
  }

  click() {
    this.dispatchEvent(new Event("click"));
  }

  getContext() {
    return {
      clearRect: () => {
        this.strokes.length = 0;
      },
      beginPath: () => {
        this.#path = [];
      },
      moveTo: (x, y) => this.#path.push([x, y]),
      lineTo: (x, y) => this.#path.push([x, y]),
      stroke: () => this.strokes.push(this.#path),
      drawImage: (...args) => {
        this.lastImage = args;
      },
    };
  }
}

function withInspectorDocument(test) {
  const storage = new Map();
  vi.stubGlobal("document", {
    body: new InspectorTestElement("body"),
    createElement: (tag) => new InspectorTestElement(tag),
  });
  vi.stubGlobal("localStorage", {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    key: (index) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  });
  try {
    test();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("inspector regressions", () => {
  it("mounts tab panels and selects them through native buttons", () =>
    withInspectorDocument(() => {
      const inspector = new Inspector();
      const custom = new Tab({ id: "custom", name: "Custom" });
      inspector.addTab(custom);
      document.body.appendChild(inspector.domElement);
      const [controls, panels] = inspector.domElement.children;
      expect(Array.from(panels?.children ?? [])).toContain(custom.domElement);
      expect(inspector.performanceTab.domElement.hidden).toBe(false);
      expect(custom.domElement.hidden).toBe(true);
      const button = controls.children.find(
        (element) => element.textContent === "Custom",
      );
      expect(button?.tagName).toBe("BUTTON");
      button.click();
      expect(custom.isActive()).toBe(true);
      expect(custom.domElement.hidden).toBe(false);
      expect(inspector.performanceTab.domElement.hidden).toBe(true);
      inspector.dispose();
    }));

  it("captures and groups renderer calls and unhooks on stop and replacement", () => {
    const inspector = new Inspector();
    const renderer = {
      render() {
        this.clear();
        this.clear();
        return 1;
      },
      clear() {},
    };
    const replacement = {
      render() {
        return 2;
      },
    };
    const render = renderer.render;
    const timeline = inspector.timelineTab;
    inspector.setRenderer(renderer);
    timeline.startRecording();
    expect(renderer.render()).toBe(1);
    inspector.resolveFrame(40);
    inspector.updateCycle();
    expect(timeline.selectFrame(0)).toMatchObject({ fps: 25 });
    timeline.renderTimelineTrack();
    expect(timeline.domElement.textContent).toContain("clearx2");

    inspector.setRenderer(replacement);
    expect(renderer.render).toBe(render);
    renderer.render();
    expect(replacement.render()).toBe(2);
    inspector.updateCycle();
    expect(timeline.frames).toHaveLength(2);
    timeline.stopRecording();
    replacement.render();
    inspector.updateCycle();
    expect(timeline.frames).toHaveLength(2);
    inspector.dispose();
  });

  it("records measured pass durations and resolved frame rate", () => {
    const inspector = new RendererInspector();
    inspector.begin();
    inspector.beginRender("main");
    inspector.resolveTimestamp("main", 8);
    inspector.finishRender("main");
    inspector.resolveFrame(40);
    expect(inspector.getPrimaryPass()?.durationMs).toBe(8);
    expect(inspector.finish().fps).toBe(25);
    inspector.begin();
    inspector.beginRender("main");
    expect(inspector.getPrimaryPass()?.durationMs).toBe(0);
    inspector.finishRender("main");
    inspector.resolveTimestamp("main", 4);
    expect(inspector.getPrimaryPass()?.durationMs).toBe(4);
  });

  it("disposes removed and replaced tabs and activates the successor", () => {
    const inspector = new Inspector();
    const old = new Tab({ id: "custom" });
    const replacement = new Tab({ id: "custom" });
    const disposeOld = vi.spyOn(old, "dispose");
    const disposeReplacement = vi.spyOn(replacement, "dispose");
    inspector.addTab(old);
    inspector.setActiveTab("custom");
    inspector.profiler.detachTab("custom");
    inspector.addTab(replacement);
    expect(disposeOld).toHaveBeenCalledOnce();
    expect(old.inspector).toBeNull();
    expect(old.isActive()).toBe(false);
    expect(inspector.profiler.detachedWindows.has("custom")).toBe(false);
    expect(replacement.isActive()).toBe(true);

    expect(inspector.removeTab("custom")).toBe(true);
    expect(disposeReplacement).toHaveBeenCalledOnce();
    expect(replacement.isActive()).toBe(false);
    expect(inspector.performanceTab.isActive()).toBe(true);
    inspector.dispose();
    expect(disposeOld).toHaveBeenCalledOnce();
    expect(disposeReplacement).toHaveBeenCalledOnce();
  });

  it("releases the timeline renderer and recording on inspector disposal", () => {
    const inspector = new Inspector();
    const render = () => 1;
    const renderer = { render };
    inspector.setRenderer(renderer);
    inspector.timelineTab.startRecording();
    renderer.render();
    inspector.updateCycle();
    inspector.dispose();
    expect(inspector.timelineTab.renderer).toBeNull();
    expect(inspector.timelineTab.recording).toBe(false);
    expect(inspector.timelineTab.frames).toHaveLength(0);
    expect(renderer.render).toBe(render);
  });

  it("uses native widgets and updates values from browser events", () =>
    withInspectorDocument(() => {
      const edited = vi.fn();
      const checkbox = new ValueCheckbox();
      checkbox.onChange(edited);
      expect(checkbox.domElement.tagName).toBe("INPUT");
      expect(checkbox.domElement.type).toBe("checkbox");
      checkbox.domElement.checked = true;
      checkbox.domElement.dispatchEvent(new Event("change"));
      expect(checkbox.getValue()).toBe(true);
      expect(edited).toHaveBeenCalledWith(true);
      checkbox.setValue(false);
      expect(checkbox.domElement.checked).toBe(false);

      const action = vi.fn();
      const button = new ValueButton("Run", action);
      expect(button.domElement.tagName).toBe("BUTTON");
      button.domElement.click();
      expect(action).toHaveBeenCalledOnce();
      for (const [value, tag, type] of [
        [new ValueColor(), "INPUT", "color"],
        [new ValueNumber(), "INPUT", "number"],
        [new ValueSelect(["a", "b"]), "SELECT", undefined],
        [new ValueSlider(), "INPUT", "range"],
        [new ValueString(), "INPUT", "text"],
      ]) {
        expect(value.domElement.tagName).toBe(tag);
        if (type) expect(value.domElement.type).toBe(type);
      }
      const select = new ValueSelect(["a", "b"]);
      select.onChange(edited);
      select.domElement.value = "b";
      select.domElement.dispatchEvent(new Event("change"));
      expect(select.getValue()).toBe("b");
      expect(edited).toHaveBeenLastCalledWith("b");
    }));

  it("draws the recorded graph samples on a canvas", () =>
    withInspectorDocument(() => {
      const graph = new Graph(200, 80);
      const line = graph.addLine("fps");
      graph.addPoint(line, 60);
      graph.addPoint(line, 30);
      graph.draw();
      expect(graph.domElement.tagName).toBe("CANVAS");
      expect(graph.domElement.strokes).toEqual([
        [
          [0, 0],
          [200, 40],
        ],
      ]);
    }));

  it("preserves nested item elements when updating parent text", () =>
    withInspectorDocument(() => {
      const parent = new Item("Parent");
      const child = new Item("Child");
      parent.add(child);
      parent.setValue("new");
      expect(parent.domElement.textContent).toContain("Parent: new");
      expect(parent.domElement.textContent).toContain("Child");
      expect(() => parent.remove(child)).not.toThrow();
    }));

  it("restores the dimensions from before maximization", () => {
    const profiler = new Profiler();
    profiler.width = 520;
    profiler.height = 290;
    profiler.toggleMaximize();
    expect(profiler.getSize()).toEqual({ width: 960, height: 540 });
    profiler.toggleMaximize();
    expect(profiler.getSize()).toEqual({ width: 520, height: 290 });
  });

  it("draws a registered preview and forwards input to its source", () =>
    withInspectorDocument(() => {
      const viewer = new Viewer();
      const source = document.createElement("canvas");
      const onPointer = vi.fn();
      source.addEventListener("pointermove", onPointer);
      viewer.addNodeItem("albedo", { width: 64, height: 32, source });
      viewer.showNodeView("albedo");
      const preview = viewer.domElement.children.find(
        (element) => element.tagName === "CANVAS",
      );
      expect(preview?.lastImage).toEqual([source, 0, 0, 64, 32]);
      viewer.setupEventForwarding();
      preview.dispatchEvent(new Event("pointermove"));
      expect(onPointer).toHaveBeenCalledOnce();
      viewer.dispose();
      preview.dispatchEvent(new Event("pointermove"));
      expect(onPointer).toHaveBeenCalledOnce();
    }));

  it("restores extension toggles saved under their existing storage keys", () =>
    withInspectorDocument(() => {
      const settings = new Settings();
      settings.setActiveExtension("saved-on", true);
      settings.setActiveExtension("saved-off", false);
      localStorage.setItem("fourjs-inspector-ext-enabled:legacy", "true");
      const restored = new Settings();
      expect(restored.activeExtensions.get("saved-on")).toBe(true);
      expect(restored.activeExtensions.get("saved-off")).toBe(false);
      expect(restored.activeExtensions.get("legacy")).toBe(true);
      const inspector = new Inspector();
      const activation = vi.fn();
      inspector.onExtension("saved-on", activation);
      expect(activation).toHaveBeenCalledWith(true);
      inspector.dispose();
    }));

  it("restores the saved viewer selection as resources register", () =>
    withInspectorDocument(() => {
      const viewer = new Viewer();
      viewer.showNodeView("albedo");
      viewer.saveLastView();
      const restored = new Viewer();
      restored.addNodeItem("albedo");
      expect(restored.viewMode).toBe("node");
      expect(restored.selectedNodeId).toBe("albedo");
    }));

  it("ignores unsupported values before updating either storage backend", () => {
    withInspectorDocument(() => {
      setItem("unsupported-browser", undefined);
      expect(getItem("unsupported-browser", "default")).toBe("default");
      expect(localStorage.getItem("unsupported-browser")).toBeNull();
    });
    setItem("unsupported-headless", "previous");
    setItem("unsupported-headless", undefined);
    expect(getItem("unsupported-headless", "default")).toBe("previous");
  });

  it("formats fractional byte counts with the byte unit", () => {
    expect(formatBytes(0.5)).toBe("1 B");
  });
});

describe("compat inspector review fixes", () => {
  it("shows app.stats frame times, given in seconds, as milliseconds", () => {
    const tab = new Performance();
    tab.resolveStats({ cpuFrameTime: 0.004, gpuFrameTime: 0.002 });
    expect(tab.updateText()).toContain("CPU 4.00 ms | GPU 2.00 ms");
    tab.resolveStats({ cpuFrameTime: NaN, gpuFrameTime: NaN });
    expect(tab.updateText()).toContain("CPU 4.00 ms | GPU 2.00 ms");
  });

  it("renders a bounded, filtered log in the console panel", () => {
    const tab = new Console();
    const text = () => tab.domElement.textContent;
    const rows = () => tab.domElement.children[1].children;
    tab.addMessage("info", "hello");
    tab.addMessage("info", "hello");
    expect(text()).toContain("[info] hello (x2)");
    expect(rows().length).toBe(1);
    for (let i = 0; i < 205; i += 1) tab.addMessage("warn", `m${i}`);
    expect(rows().length).toBe(200);
    expect(text()).not.toContain("hello");
    tab.filterText = "m204";
    tab.applyFilters();
    expect(rows().filter((row) => !row.hidden).length).toBe(1);
    tab.addMessage("info", "other");
    expect(rows().at(-1).hidden).toBe(true);
  });

  it("counts render-target bytes once", () => {
    const target = new RenderTarget({ width: 64, height: 64 });
    try {
      const expected = geometryMemoryBytes() + textureMemoryBytes();
      const tab = new Memory();
      const addPoint = vi.spyOn(tab.graph, "addPoint");
      tab.updateGraph();
      expect(addPoint.mock.calls[0][1]).toBe(expected);
      expect(tab.updateText()).toContain(`(${formatBytes(expected)})`);
    } finally {
      target.dispose();
    }
  });

  it("calls item-click listeners on a click on the item label", () => {
    const item = new Item("Row");
    const clicked = vi.fn();
    item.onItemClick(clicked);
    item.domElement.children[0].dispatchEvent(new Event("click"));
    expect(clicked).toHaveBeenCalledWith(item);
  });
});
