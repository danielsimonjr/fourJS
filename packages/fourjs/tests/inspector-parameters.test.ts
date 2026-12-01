import { InspectorGraphCanvas } from "../src/inspector-graph-canvas.js";
import { boxGeometry } from "@fourjs/geometry";
import { NodeMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  OrthographicCamera,
  resolveWorldTransform,
  Scene,
} from "@fourjs/scene";
import type { ShaderGraph } from "@fourjs/materials";
import { expect, it, vi } from "vitest";
import {
  ConsoleInspector,
  ShaderGraphInspector,
  InspectorSettings,
  FrameTimelineInspector,
  ParameterInspector,
} from "../src/diagnostics.js";

class Element extends EventTarget {
  children: Element[] = [];
  ownerDocument = { createElement: () => new Element() };
  textContent: string | null = null;
  attrs = new Map<string, string>();
  value = "";
  checked = false;
  hidden = false;
  removed = false;
  setPointerCapture(_id: number) {}
  blur() {}
  append(...els: Element[]) {
    this.children.push(...els);
  }
  remove() {
    this.removed = true;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
}
it("refreshes bound controls, normalizes numeric input and disconnects retained elements", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Lights");
  let n = 2,
    visible = true,
    mode = 5;
  const changed = vi.fn((v: number) => {
    n = v;
  });
  const modes = new Map([
    ["One", 1],
    ["Five", 5],
  ]);
  panel
    .addNumber("Power", () => n, changed, { min: 0, max: 4, step: 0.5 })
    .addNumber("Free", () => n, changed)
    .addBoolean(
      "Visible",
      () => visible,
      (v) => {
        visible = v;
      },
    )
    .addChoice(
      "Mode",
      modes,
      () => mode,
      (v) => {
        mode = v;
      },
    )
    .addAction("Reset", () => {
      n = 1;
    });
  const [header, num, free, check, select, action] = host.children[0].children;
  expect(header.textContent).toBe("Lights");
  const box = num.children[0].children[1],
    slider = num.children[1],
    toggle = check.children[0].children[1],
    choice = select.children[0].children[1];
  box.value = "77";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(4);
  expect(slider.value).toBe("4");
  slider.value = "2.5";
  slider.dispatchEvent(new Event("input"));
  expect(n).toBe(2.5);
  expect(box.value).toBe("2.5");
  box.value = "";
  box.dispatchEvent(new Event("change"));
  box.value = "bogus";
  box.dispatchEvent(new Event("change"));
  expect(changed).toHaveBeenCalledTimes(2);
  const text = free.children[0].children[1];
  text.value = "-26";
  text.dispatchEvent(new Event("change"));
  expect(n).toBe(-26);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  expect(visible).toBe(false);
  choice.value = "0";
  choice.dispatchEvent(new Event("change"));
  expect(mode).toBe(1);
  choice.value = "20";
  choice.dispatchEvent(new Event("change"));
  expect(choice.value).toBe("0");
  mode = 5;
  panel.refresh();
  expect(choice.value).toBe("1");
  action.dispatchEvent(new Event("click"));
  expect(slider.value).toBe("1");
  for (const range of [
    { min: NaN, max: 2 },
    { min: 0, max: NaN },
    { min: 3, max: 2 },
    { min: 0, max: 2, step: 0 },
    { min: 0, max: 2, step: NaN },
  ])
    expect(() => panel.addNumber("invalid", () => n, changed, range)).toThrow();
  panel.addNumber("Default step", () => n, changed, { min: 0, max: 3 });
  panel.dispose();
  panel.dispose();
  action.dispatchEvent(new Event("click"));
  box.value = "3";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(1);
  expect(host.children[0].removed).toBe(true);
  expect(() => panel.addAction("Gone", () => {})).toThrow(/disposed/);
});

it("preserves individual control identity while editing, hiding and renaming repeated labels", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Material");
  let text = "Original",
    color = "#112233",
    n = 2;
  panel
    .addText(
      "Value",
      () => text,
      (v) => {
        text = v;
      },
    )
    .addColor(
      "Value",
      () => color,
      (v) => {
        color = v;
      },
    )
    .addNumber(
      "Gain",
      () => n,
      (v) => {
        n = v;
      },
      { min: 0, max: 4 },
    )
    .addAction("Apply", () => {});
  const [, textRow, colorRow, numRow, button] = host.children[0].children;
  const field = textRow.children[0].children[1],
    picker = colorRow.children[0].children[1];
  const [title, tint, gain, apply] = panel.controls;
  title.rename("Title");
  tint.rename("Tint");
  tint.setVisible(false);
  expect(textRow.children[0].children[0].textContent).toBe("Title");
  expect(colorRow.children[0].children[0].textContent).toBe("Tint");
  expect(colorRow.hidden).toBe(true);
  tint.setVisible(true);
  expect(colorRow.hidden).toBe(false);
  gain.rename("Exposure");
  expect(numRow.children[1].attrs.get("aria-label")).toBe("Exposure slider");
  apply.rename("Save");
  expect(button.textContent).toBe("Save");
  field.value = "";
  field.dispatchEvent(new Event("input"));
  expect(text).toBe("");
  picker.value = "#998877";
  picker.dispatchEvent(new Event("input"));
  expect(color).toBe("#998877");
  text = "From model";
  panel.refresh();
  expect(field.value).toBe("From model");
  panel.dispose();
  expect(panel.controls).toHaveLength(0);
  field.value = "detached";
  field.dispatchEvent(new Event("input"));
  expect(text).toBe("From model");
});

it("scrubs a number with one pointer and releases it on cancellation or completion", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Gain");
  let n = 1;
  panel.addNumber(
    "Value",
    () => n,
    (v) => {
      n = v;
    },
  );
  const field = host.children[0].children[1].children[0].children[1];
  const send = (name: string, x: number, y: number, id = 4, button = 0) => {
    field.dispatchEvent(
      Object.assign(new Event(name), {
        clientX: x,
        clientY: y,
        pointerId: id,
        button,
      }),
    );
  };
  send("pointerdown", 0, 10, 4, 2);
  send("pointermove", 0, 0);
  expect(n).toBe(1);
  send("pointerdown", 0, 10);
  send("pointerdown", 0, 12, 5);
  send("pointermove", 5, 10);
  send("pointermove", 0, -9);
  expect(n).toBe(1);
  send("pointerdown", 0, 10);
  send("pointermove", 0, 9);
  send("pointermove", 0, 6);
  send("pointermove", 0, -4, 5);
  expect(n).toBe(1);
  send("pointermove", 0, -4);
  expect(n).toBe(2);
  send("pointerup", 0, -4, 5);
  send("pointermove", 0, 1);
  expect(n).toBe(1.5);
  send("pointercancel", 0, 1);
  send("pointermove", 0, -14);
  expect(n).toBe(1.5);
  send("pointerdown", 0, 10);
  send("pointermove", 0, 6);
  send("pointermove", 0, -4);
  send("pointerup", 0, -4);
  send("pointermove", 0, -14);
  expect(n).toBe(2.5);
  panel.dispose();
});

it("filters and copies a bounded console while retaining unread and repeated diagnostics", async () => {
  const host = new Element(),
    writeText = vi.fn(),
    panel = new ConsoleInspector(host, writeText);
  panel.setActive(false);
  panel.addMessage("warn", "Frame late");
  panel.addMessage("warn", "Frame late");
  panel.addMessage("error", "Frame lost");
  panel.addMessage("info", "Booted");
  expect(panel.unreadWarnings).toBe(2);
  expect(panel.unreadErrors).toBe(1);
  panel.setFilter("fRaMe");
  expect(panel.visibleText).toBe("Frame late\nFrame lost");
  panel.setLevelEnabled("warn", false);
  await panel.copy();
  expect(writeText).toHaveBeenCalledWith("Frame lost");
  panel.setActive(true);
  expect(panel.unreadErrors).toBe(0);
  expect(panel.unreadWarnings).toBe(0);
  panel.setFilter("");
  panel.setLevelEnabled("warn", true);
  for (let i = 0; i < 201; i++) panel.addMessage("info", "Line " + i);
  const lines = panel.visibleText.split("\n");
  expect(lines).toHaveLength(200);
  expect(lines[0]).toBe("Line 1");
  expect(lines.at(-1)).toBe("Line 200");
  panel.dispose();
  expect(panel.visibleText).toBe("");
  expect(() => panel.addMessage("warn", "gone")).toThrow(/disposed/);
  const offline = new ConsoleInspector(host);
  try {
    const [controls, , status] = host.children.at(-1)!.children;
    const [, filter, , warnings, , copy] = controls.children;
    offline.addMessage("warn", "Slow frame");
    offline.addMessage("info", "Booted");
    const text = filter.children[0].children.at(-1)!;
    text.value = "frame";
    text.dispatchEvent(new Event("input"));
    expect(offline.visibleText).toBe("Slow frame");
    const enabled = warnings.children[0].children.at(-1)!;
    enabled.checked = false;
    enabled.dispatchEvent(new Event("change"));
    expect(offline.visibleText).toBe("");
    await expect(offline.copy()).rejects.toThrow(/clipboard/i);
    copy.dispatchEvent(new Event("click"));
    await vi.waitFor(() =>
      expect(status.textContent).toBe("Clipboard unavailable"),
    );
  } finally {
    offline.dispose();
  }
});

it("records bounded frame statistics, scrubs, exports and releases controls", () => {
  const host = new Element();
  expect(() => new FrameTimelineInspector(host, 0)).toThrow(RangeError);
  const timeline = new FrameTimelineInspector(host, 2);
  const [record, clear, scrub, detail] = host.children[0].children;
  const submit = vi.fn(() => 12);
  timeline.beginFrame(0, 1);
  expect(timeline.pass("unrecorded", {}, submit)).toBe(12);
  record.dispatchEvent(new Event("click"));
  timeline.pass("before frame", {}, submit);
  const renderer = { statistics: { drawCalls: 3, triangles: 9, instances: 1 } };
  for (const id of [1, 2, 3]) {
    timeline.beginFrame(id, id === 3 ? 0 : 0.02);
    timeline.pass("scene", renderer, () => {
      renderer.statistics.drawCalls++;
      renderer.statistics.triangles += 12;
      renderer.statistics.instances += 2;
    });
    timeline.pass("compute", {}, submit);
  }
  record.dispatchEvent(new Event("click"));
  expect(timeline.frames.map((f) => f.id)).toEqual([2, 3]);
  expect(JSON.parse(timeline.exportJSON())[1].fps).toBe(0);
  scrub.value = "0";
  scrub.dispatchEvent(new Event("input"));
  expect(JSON.parse(detail.textContent!)).toEqual({
    id: 2,
    fps: 50,
    calls: [
      { method: "scene", drawCalls: 1, triangles: 12, instances: 2 },
      { method: "compute", drawCalls: null, triangles: null, instances: null },
    ],
  });
  clear.dispatchEvent(new Event("click"));
  expect(timeline.frames).toEqual([]);
  timeline.dispose();
  expect(host.children[0].removed).toBe(true);
});

it("restores registered editors, respects storage scope and owns only mounted controls", () => {
  const host = new Element(),
    data = new Map<string, string>(),
    storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };
  const panel = (url: string) => new InspectorSettings(host, { storage, url });
  const a = panel("one"),
    mount = vi.fn();
  expect(() => a.setActive("missing", true)).toThrow();
  a.register("edit", mount);
  expect(() => a.register("edit", mount)).toThrow();
  a.setActive("edit", true);
  a.setActive("edit", true);
  expect(mount).toHaveBeenCalledTimes(1);
  a.dispose();
  const b = panel("one");
  b.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(2);
  b.setScope("origin");
  b.dispose();
  const c = panel("two");
  c.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(3);
  c.setActive("edit", false);
  c.setActive("edit", true);
  c.setScope("url");
  c.dispose();
  const d = panel("three");
  d.register("edit", mount);
  expect(mount).toHaveBeenCalledTimes(4);
  const [settings] = host.children.slice(-1);
  const clear = settings.children.find(
    (row) => row.textContent === "Clear settings",
  )!;
  const edit = settings.children.find(
    (row) => row.children[0]?.children[0]?.textContent === "edit",
  )!;
  const input = edit.children[0].children[1];
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  expect(mount).toHaveBeenCalledTimes(5);
  clear.dispatchEvent(new Event("click"));
  expect(data.size).toBe(0);
  d.register("broken", () => {
    throw Error("editor failed");
  });
  expect(() => d.setActive("broken", true)).toThrow("editor failed");
  d.dispose();
});
it("keeps editor controls usable when persisted data is malformed or storage is denied", () => {
  const host = new Element(),
    storage = {
      getItem: () => "{",
      setItem: () => {
        throw Error("quota");
      },
      removeItem: () => {
        throw Error("denied");
      },
    };
  const panel = new InspectorSettings(host, { storage });
  panel.setScope("origin");
  panel.clear();
  panel.dispose();
});
it("restores boolean preferences before editing and reapplies defaults on clear", () => {
  let raw: string | null = null;
  const host = new Element(),
    storage = {
      getItem: () => raw,
      setItem: (_key: string, value: string) => {
        raw = value;
      },
      removeItem: () => {
        raw = null;
      },
    };
  const apply = vi.fn();
  const a = new InspectorSettings(host, { storage, url: "site" });
  a.addBoolean("Overdraw", false, apply);
  expect(() => a.addBoolean("Overdraw", false, apply)).toThrow();
  const input = host.children[0].children.at(-1)!.children[0].children[1];
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  expect(apply).toHaveBeenLastCalledWith(true);
  a.dispose();
  const b = new InspectorSettings(host, { storage, url: "site" });
  b.addBoolean("Overdraw", false, apply);
  expect(apply).toHaveBeenLastCalledWith(true);
  b.clear();
  expect(apply).toHaveBeenLastCalledWith(false);
  b.dispose();
});

it("observes native method order and restores descriptors across independent recorders", () => {
  class Renderer {
    draw(this: void, n: number) {
      return n + 1;
    }
    run() {
      return this.draw(2);
    }
    fail() {
      throw new Error("driver failure");
    }
    get unavailable() {
      throw Error("Getter must not run");
    }
  }
  const a = new FrameTimelineInspector(new Element()),
    host = new Element(),
    b = new FrameTimelineInspector(host);
  const r = new Renderer(),
    original = r.draw;
  const invalid = () => a.observe(r, ["draw", "unavailable"]);
  expect(invalid).toThrow(/observable/);
  expect(Object.hasOwn(r, "draw")).toBe(false);
  const stop = a.observe(r, ["draw", "run", "draw", "fail"]);
  b.observe(r, ["draw", "run", "fail"]);
  expect(r.draw).toBe(original);
  for (const p of [a, b]) {
    p.start();
    p.beginFrame(1, 0.1);
  }
  expect(r.run()).toBe(3);
  expect(() => r.fail()).toThrow("driver failure");
  expect(a.frames[0].calls.map((c) => c.method)).toEqual(["run", "draw"]);
  expect(b.frames[0].calls).toEqual(a.frames[0].calls);
  stop();
  stop();
  r.draw(4);
  b.stop();
  const [, , , detail, mode] = host.children[0].children;
  mode.value = "counts";
  mode.dispatchEvent(new Event("change"));
  expect(detail.textContent).toBe("draw × 2\nrun × 1");
  mode.value = "hierarchy";
  mode.dispatchEvent(new Event("change"));
  expect(detail.textContent).toBe("run × 1\n  draw × 1\ndraw × 1");
  b.dispose();
  expect(r.draw).toBe(original);
  a.dispose();
  const own = Object.defineProperty({ draw: original }, "draw", {
    enumerable: false,
    configurable: false,
    writable: true,
  });
  const c = new FrameTimelineInspector(new Element());
  const release = c.observe(own, ["draw"]);
  release();
  expect(Object.getOwnPropertyDescriptor(own, "draw")?.value).toBe(original);
  const external = c.observe(r, ["draw"]);
  c.start();
  const replacement = () => 42;
  r.draw = replacement;
  external();
  expect(r.draw).toBe(replacement);
  c.stop();
  const changed = { method: () => 1 };
  c.observe(r, ["run"]);
  c.observe(changed, ["method"]);
  Object.defineProperty(changed, "method", { value: 0 });
  expect(() => c.start()).toThrow(/observable/);
  expect(Object.hasOwn(r, "run")).toBe(false);
  c.dispose();
});

it("edits graph connections and constants, rejects failed application and restores independent named graphs", () => {
  const host = new Element(),
    memory = new Map<string, string>();
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
  };
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
      { kind: "binary", op: "add", left: 0, right: 1 },
    ],
    color: 2,
  };
  const bind = vi.fn();
  const editor = new ShaderGraphInspector(host, storage);
  expect(() => editor.graph).toThrow(/Select/);
  editor.add("Surface", graph, bind);
  editor.add("Effect", { ...graph, domain: "screen" }, () => {});
  expect(() => editor.add("Surface", graph, bind)).toThrow(/unique/);
  expect(() => editor.select("unknown")).toThrow();
  expect(Object.isFrozen(graph.nodes)).toBe(false);
  const elements = (node: Element): Element[] =>
    node.removed ? [] : [node, ...node.children.flatMap(elements)];
  const find = (name: string) =>
    elements(host).find((node) => node.textContent === name)!;
  function choice(name: string, label: string) {
    const wrapper = elements(host).find((el) =>
      el.children.some((child) => child.textContent === name),
    )!;
    const control = wrapper.children[1];
    control.value = control.children.find(
      (el) => el.textContent === label,
    )!.value;
    control.dispatchEvent(new Event("change"));
  }
  choice("Selected node", "2 · binary");
  choice("Left input", "1 · constant");
  expect(editor.graph.nodes[2]).toMatchObject({ left: 1, right: 1 });
  choice("Right input", "0 · constant");
  choice("Selected node", "0 · constant");
  const component = elements(host).find((el) =>
    el.children.some((child) => child.textContent === "Component 1"),
  )!.children[1];
  component.value = "0.25";
  component.dispatchEvent(new Event("change"));
  expect(editor.graph.nodes[0]).toMatchObject({ value: [0.25, 0, 0, 1] });
  const textareas = () =>
    elements(host).filter(
      (el) =>
        el.attrs.has("aria-label") &&
        el.attrs.get("aria-label")!.endsWith("JSON"),
    );
  const [nodeInput, graphInput] = textareas();
  nodeInput.value = '{"kind":"constant","type":"vec4","value":[0,0,1,1]}';
  find("Append node").dispatchEvent(new Event("click"));
  expect(editor.graph.nodes.length).toBe(4);
  find("Replace node").dispatchEvent(new Event("click"));
  choice("Fragment color", "3 · constant");
  expect(editor.graph.color).toBe(3);
  const prior = editor.graph;
  editor.setGraph({
    ...prior,
    nodes: [
      ...prior.nodes,
      { kind: "swizzle", source: 0, pattern: "x" },
      { kind: "compose", type: "vec4", parts: [4, 4, 4, 4] },
    ],
    color: 5,
  });
  choice("Selected node", "4 · swizzle");
  choice("Source input", "1 · constant");
  expect(editor.graph.nodes[4]).toMatchObject({ source: 1 });
  choice("Selected node", "5 · compose");
  choice("Part 2", "0 · constant");
  expect(editor.graph.nodes[5]).toMatchObject({ parts: [4, 4, 4, 4] });
  editor.setGraph(prior);
  const serialized = editor.exportGraph();
  graphInput.value = "{";
  find("Apply graph JSON").dispatchEvent(new Event("click"));
  const status = elements(host).find((el) => el.attrs.has("aria-live"))!;
  expect(status.textContent).not.toBe("");
  expect(editor.exportGraph()).toBe(serialized);
  graphInput.value = serialized;
  find("Apply graph JSON").dispatchEvent(new Event("click"));
  expect(status.textContent).toBe("");
  bind.mockImplementationOnce(() => {
    throw new Error("binding failed");
  });
  expect(() => editor.setGraph(graph)).toThrow(/binding failed/);
  expect(editor.exportGraph()).toBe(serialized);
  choice("Active graph", "Effect");
  expect(() => editor.importGraph(serialized)).toThrow(/domain/);
  expect(editor.graph.domain).toBe("screen");
  const reopened = new ShaderGraphInspector(new Element(), storage);
  reopened.add("Surface", graph, bind);
  expect(reopened.exportGraph()).toBe(serialized);
  find("Reset graph").dispatchEvent(new Event("click"));
  reopened.reset();
  expect(memory.size).toBe(0);
  editor.dispose();
  editor.dispose();
  reopened.dispose();
  expect(() => editor.add("x", graph, bind)).toThrow(/disposed/);
});

it("keeps shader graphs editable when stored data is invalid or storage is unavailable", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [{ kind: "constant", type: "vec4", value: [1, 1, 1, 1] }],
    color: 0,
  };
  const storage = {
    getItem: () => "{",
    setItem: () => {
      throw new Error("storage");
    },
    removeItem: () => {
      throw new Error("storage");
    },
  };
  const editor = new ShaderGraphInspector(new Element(), storage);
  editor.add("one", graph, () => {});
  editor.setGraph(graph);
  editor.reset();
  expect(editor.graph.color).toBe(0);
  editor.dispose();
});

it("owns scene-picking listeners and highlights while handling canceled, missing or zero-sized views", () => {
  const host = new Element(),
    editor = new ShaderGraphInspector(host);
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [{ kind: "constant", type: "vec4", value: [1, 0, 0, 1] }],
    color: 0,
  };
  editor.add("Box", graph, () => {});
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.set(0, 0, 4);
  camera.updateProjectionMatrix();
  const mesh = new Mesh(boxGeometry(), new NodeMaterial(graph));
  scene.add(mesh);
  const rect = { left: 30, top: 40, width: 400, height: 200 };
  type Listener = (event: {
    pointerId: number;
    clientX: number;
    clientY: number;
  }) => void;
  const listeners = new Map<string, Listener>();
  const surface = {
    getBoundingClientRect: () => rect,
    addEventListener(kind: string, listener: Listener) {
      listeners.set(kind, listener);
    },
    removeEventListener(kind: string, listener: Listener) {
      if (listeners.get(kind) === listener) listeners.delete(kind);
    },
  };
  let view: { scene: Scene; camera: OrthographicCamera } | null = {
    scene,
    camera,
  };
  const pick = editor.listenToScene(
    surface,
    () => view,
    () => "Box",
  );
  const pointer = (kind: string, id = 1, x = 230, y = 140) =>
    listeners.get(kind)?.({ pointerId: id, clientX: x, clientY: y });
  pointer("pointerup");
  pointer("pointerdown");
  pointer("pointercancel");
  pointer("pointerup");
  pointer("pointerdown");
  pointer("pointerup", 2);
  pointer("pointerup", 1, 240);
  expect(pick.object).toBeUndefined();
  view = null;
  pointer("pointerdown");
  pointer("pointerup");
  expect(pick.object).toBeUndefined();
  view = { scene, camera };
  rect.width = 0;
  pointer("pointerdown");
  pointer("pointerup");
  rect.width = 400;
  expect(pick.object).toBeUndefined();
  pointer("pointerdown");
  pointer("pointerup");
  expect(pick.object).toBe(mesh);
  mesh.position.set(1, 0, 0);
  pick.refresh();
  expect(resolveWorldTransform(scene.children[1]).elements[12]).toBeCloseTo(1);
  editor.select();
  expect(editor.selectedName).toBeUndefined();
  expect(pick.object).toBeUndefined();
  const other = editor.listenToScene(
    surface,
    () => view,
    () => "Box",
  );
  mesh.position.set(0, 0, 0);
  pointer("pointerdown");
  pointer("pointerup");
  expect(other.object).toBe(mesh);
  editor.dispose();
  expect(scene.children).toEqual([mesh]);
  pointer("pointerdown");
  pointer("pointerup");
  expect(other.object).toBeUndefined();
  expect(() => editor.select("Box")).toThrow(/disposed/);
  expect(() =>
    editor.listenToScene(
      surface,
      () => view,
      () => "Box",
    ),
  ).toThrow(/disposed/);
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
});

it("draws dependency edges, pans a scaled canvas and detaches its retained listeners", () => {
  const host = new Element();
  const ctx = {
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
  };
  const rect = { left: 4, top: 12, width: 320, height: 110 };
  const canvas = Object.assign(new Element(), {
    width: 0,
    height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => rect,
  });
  host.ownerDocument.createElement = () => canvas;
  const select = vi.fn();
  const diagram = new InspectorGraphCanvas(host, select);
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: Array.from({ length: 7 }, () => ({
      kind: "constant",
      type: "vec4",
      value: [0, 0, 0, 1],
    })),
    color: 0,
  };
  const nodes = graph.nodes.slice();
  for (let i = 0; i < 5; i++)
    nodes.push({
      kind: "binary",
      op: "multiply",
      left: nodes.length - 1,
      right: 0,
    });
  const complete = { ...graph, nodes, color: nodes.length - 1 };
  diagram.show(complete, 0);
  expect(ctx.bezierCurveTo).toHaveBeenCalled();
  const fire = (type: string, id = 1, x = 25, y = 25) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), { pointerId: id, clientX: x, clientY: y }),
    );
  fire("pointerup");
  fire("pointerdown");
  fire("pointerdown", 2);
  fire("pointermove", 2);
  fire("pointerup", 2);
  fire("pointerup");
  expect(select).toHaveBeenLastCalledWith(0);
  fire("pointerdown", 1, 212, 105);
  fire("pointermove", 1, 25, 105);
  fire("pointerup", 1, 25, 105);
  expect(select).toHaveBeenCalledTimes(1);
  diagram.show(complete, complete.color);
  expect(ctx.fillText.mock.calls.at(-1)?.[0]).toContain("multiply");
  diagram.show(complete, 6);
  fire("pointerdown");
  fire("pointercancel");
  fire("pointerup");
  fire("pointerdown");
  fire("lostpointercapture");
  fire("pointerup");
  rect.width = 0;
  fire("pointerdown");
  rect.width = 320;
  fire("pointerdown");
  rect.height = 0;
  fire("pointermove");
  fire("pointerup");
  rect.height = 110;
  diagram.show(undefined);
  fire("pointerdown");
  fire("pointerup");
  diagram.dispose();
  fire("pointerdown");
  fire("pointerup");
  expect(canvas.removed).toBe(true);
  expect(select).toHaveBeenCalledTimes(1);
});

it("edits uniforms on the current material while preserving graph identity and sibling components", () => {
  const host = new Element(),
    editor = new ShaderGraphInspector(host);
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "uniform", type: "vec4", name: "tint" },
      { kind: "uniform", type: "float", name: "gain" },
      { kind: "binary", op: "multiply", left: 0, right: 1 },
      { kind: "uniform", type: "mat4", name: "transform" },
      { kind: "binary", op: "multiply", left: 3, right: 2 },
    ],
    color: 4,
  };
  let current = new NodeMaterial(graph);
  const original = current;
  const bind = vi.fn((updated: ShaderGraph) => {
    current = new NodeMaterial(updated);
  });
  editor.add("Surface", graph, bind, () => current);
  function field(label: string) {
    function visit(el: Element): Element | undefined {
      if (el.removed) return;
      if (el.children[0]?.textContent === label) return el.children[1];
      for (const child of el.children) {
        const result = visit(child);
        if (result) return result;
      }
    }
    return visit(host)!;
  }
  const edit = (el: Element, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event("change"));
  };
  current.setUniform("tint", [1, 2, 3, 4]);
  editor.refresh();
  expect(field("tint.z").value).toBe("3");
  current.setUniform("tint", [7, 8, 9, 10]);
  edit(field("tint.z"), "0.25");
  expect(Array.from(current.getUniform("tint"))).toEqual([7, 8, 0.25, 10]);
  edit(field("gain"), "0.5");
  expect(current.getUniform("gain")[0]).toBe(0.5);
  edit(field("transform[3][2]"), "2");
  expect(current.getUniform("transform")[14]).toBe(2);
  expect(bind).not.toHaveBeenCalled();
  const oldControl = field("gain");
  editor.reset();
  edit(oldControl, "13");
  edit(field("gain"), "4");
  expect(current.getUniform("gain")[0]).toBe(4);
  expect(original.getUniform("gain")[0]).toBe(0.5);
  editor.select();
  editor.refresh();
  editor.dispose();
  current.dispose();
  original.dispose();
});

it("persists a renderer choice before notifying the app and restores automatic selection on clear", () => {
  const host = new Element();
  let saved: string | null = null;
  const storage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
    removeItem: () => {
      saved = null;
    },
  };
  const changes: string[] = [];
  const settings = new InspectorSettings(host, {
    url: "app",
    storage,
    onRendererChange(value) {
      const restored = new InspectorSettings(new Element(), {
        url: "app",
        storage,
      });
      expect(restored.rendererSelection).toBe(value);
      restored.dispose();
      changes.push(value);
    },
  });
  expect(settings.rendererSelection).toBe("auto");
  const input = host.children[0].children.at(-1)!.children[0].children[1];
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  input.dispatchEvent(new Event("change"));
  expect(settings.rendererSelection).toBe("webgl2");
  expect(changes).toEqual(["webgl2"]);
  settings.clear();
  settings.clear();
  expect(settings.rendererSelection).toBe("auto");
  expect(changes).toEqual(["webgl2", "auto"]);
  settings.dispose();
});
