import { describe, expect, it } from "vitest";
import { MeshStandardMaterial } from "../src/compat/three.js";
import { ColorGrading } from "../src/compat/addons/inspector/extensions/color-grading/ColorGrading.js";
import { ColorWheel } from "../src/compat/addons/inspector/extensions/color-grading/ColorWheel.js";
import { CurveEditor } from "../src/compat/addons/inspector/extensions/color-grading/CurveEditor.js";
import { LUT3DStyle } from "../src/compat/addons/inspector/extensions/color-grading/LUT3DStyle.js";
import {
  LUT_PRESETS,
  applyColorTransform,
  createDefaultParams,
  evaluateSpline,
  exportCubeFormat,
  exportLUTCanvas,
  generate3DLUTData,
  hsvToRgb,
  parseCubeFormat,
  rgbToHsv,
  sample3DLUT,
} from "../src/compat/addons/inspector/extensions/color-grading/LUTMath.js";
import { Module } from "../src/compat/addons/inspector/extensions/color-grading/modules/Module.js";
import { BrightnessModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/BrightnessModule.js";
import { ColorWheelModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js";
import { ContrastModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ContrastModule.js";
import { CurvesModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/CurvesModule.js";
import { ExposureHueModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js";
import { ExposureModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ExposureModule.js";
import { HueModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/HueModule.js";
import { ImportedCubeModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js";
import { OutputModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/OutputModule.js";
import { RendererModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/RendererModule.js";
import { SatVibranceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js";
import { SaturationModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/SaturationModule.js";
import { VibranceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/VibranceModule.js";
import { WhiteBalanceModule } from "../src/compat/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js";
import TSLGraphEditor from "../src/compat/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js";
import { TSLGraphLoader } from "../src/compat/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js";

function createFakeDocument() {
  const created = [];
  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      textContent: "",
      value: "",
      style: {},
      children,
      width: 0,
      height: 0,
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "id") node.id = String(v);
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      append(...els) {
        children.push(...els);
      },
      appendChild(el) {
        children.push(el);
        return el;
      },
      remove() {
        node.removed = true;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatch(type, evt) {
        for (const fn of listeners.get(type) ?? []) fn(evt);
      },
      getContext(kind) {
        if (kind !== "2d") return null;
        return {
          fillStyle: "",
          strokeStyle: "",
          lineWidth: 1,
          clearRect() {},
          fillRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          arc() {},
          stroke() {},
          fill() {},
          createImageData(w, h) {
            return {
              width: w,
              height: h,
              data: new Uint8ClampedArray(w * h * 4),
            };
          },
          putImageData(img) {
            node.lastImage = img;
          },
        };
      },
    };
    created.push(node);
    return node;
  };
  const head = makeNode("head");
  return {
    head,
    created,
    createElement: makeNode,
    getElementById(id) {
      return created.find((n) => n.id === id) ?? null;
    },
  };
}

describe("compat inspector/extensions/color-grading/LUTMath", () => {
  it("provides presets, default params, HSV conversion, splines, and 3D LUT roundtrip", () => {
    expect(Object.keys(LUT_PRESETS).length).toBeGreaterThanOrEqual(6);
    const params = createDefaultParams();
    expect(params.exposure).toBe(0);
    expect(params.contrast).toBe(1);
    expect(params.saturation).toBe(1);

    const hsv = rgbToHsv(0.8, 0.4, 0.2);
    const back = hsvToRgb(hsv[0], hsv[1], hsv[2]);
    expect(back[0]).toBeCloseTo(0.8, 4);
    expect(back[1]).toBeCloseTo(0.4, 4);
    expect(back[2]).toBeCloseTo(0.2, 4);

    const knots = [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.2 },
      { x: 0.75, y: 0.82 },
      { x: 1, y: 1 },
    ];
    expect(evaluateSpline(knots, -0.5)).toBe(0);
    expect(evaluateSpline(knots, 1.5)).toBe(1);
    expect(evaluateSpline(knots, 0.25)).toBeCloseTo(0.2, 5);
    expect(evaluateSpline(knots, 0.75)).toBeCloseTo(0.82, 5);
    expect(evaluateSpline([], 0.4)).toBeCloseTo(0.4, 5);
    expect(evaluateSpline([{ x: 0.5, y: 0.6 }], 0.4)).toBeCloseTo(0.6, 5);

    const identity = applyColorTransform([0.5, 0.25, 0.75], params);
    expect(identity[0]).toBeCloseTo(0.5, 5);
    expect(identity[1]).toBeCloseTo(0.25, 5);
    expect(identity[2]).toBeCloseTo(0.75, 5);

    const hdrHue = applyColorTransform([2, 0.5, 0.5], { hue: 60 });
    expect(hdrHue[0]).toBeGreaterThanOrEqual(0);
    const negVib = applyColorTransform([0.8, 0.2, 0.2], { vibrance: -0.5 });
    expect(negVib[0]).toBeLessThanOrEqual(0.8);

    const graded = applyColorTransform([0.5, 0.5, 0.5], {
      ...params,
      temperature: 20,
      tint: -10,
      exposure: 0.5,
      brightness: 0.05,
      contrast: 1.1,
      hue: 15,
      saturation: 1.2,
      vibrance: 0.2,
      lift: { r: 0.02, g: 0, b: -0.02, master: 0 },
      gamma: { r: 0, g: 0.05, b: 0, master: 0 },
      gain: { r: 0.05, g: 0, b: 0, master: 0 },
      offset: { r: 0.01, g: 0, b: 0, master: 0 },
      curves: { rgb: knots },
    });
    expect(graded[0]).toBeGreaterThan(0.5);

    const lut = generate3DLUTData(4, { ...params, exposure: 0.25 });
    expect(lut.length).toBe(4 * 4 * 4 * 3);
    const sampled = sample3DLUT(lut, 4, 0.5, 0.5, 0.5);
    expect(sampled[0]).toBeGreaterThan(0.5);

    const cube = exportCubeFormat(lut, 4, "Test Look");
    expect(cube).toContain('TITLE "Test Look"');
    expect(cube).toContain("LUT_3D_SIZE 4");

    const parsed = parseCubeFormat(cube);
    expect(parsed.size).toBe(4);
    expect(parsed.data.length).toBe(4 * 4 * 4 * 3);
    expect(parsed.data[parsed.data.length - 1]).toBeCloseTo(
      lut[lut.length - 1],
      4,
    );

    const doc = createFakeDocument();
    const canvas = exportLUTCanvas(lut, 4, doc);
    expect(canvas.width).toBe(16);
    expect(canvas.height).toBe(4);
    expect(canvas.lastImage.data.length).toBe(16 * 4 * 4);
    const headlessCanvas = exportLUTCanvas(lut, 2);
    expect(headlessCanvas.width).toBe(4);
    expect(headlessCanvas.getContext("2d")).toBeNull();
  });
});

describe("compat inspector/extensions/color-grading UI helpers and modules", () => {
  it("supports LUT3DStyle, ColorWheel, CurveEditor, and all 15 Module classes", () => {
    const doc = createFakeDocument();
    LUT3DStyle.init(doc);
    LUT3DStyle.init(doc);
    expect(doc.head.children.length).toBe(1);

    const wheelChanges = [];
    const wheel = new ColorWheel({
      label: "Lift",
      document: doc,
      onChange: (v) => wheelChanges.push(v),
    });
    wheel.setValues(0.1, -0.05, 0.02, 0.03);
    wheel.draw();
    expect(wheel.values.r).toBeCloseTo(0.1, 5);
    expect(wheelChanges.length).toBeGreaterThan(0);
    const headlessWheel = new ColorWheel();
    expect(headlessWheel.domElement).toBeNull();
    headlessWheel.setValues(0, 0, 0);

    const curveChanges = [];
    const curveEditor = new CurveEditor({
      document: doc,
      onChange: (c) => curveChanges.push(c),
    });
    curveEditor.setChannel("red");
    curveEditor.setCurves({
      red: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.6 },
        { x: 1, y: 1 },
      ],
    });
    curveEditor.render();
    curveEditor.notifyChange();
    expect(curveEditor.getCurves().red.length).toBe(3);
    expect(curveChanges.length).toBeGreaterThan(0);
    const headlessCurve = new CurveEditor();
    expect(headlessCurve.domElement).toBeNull();

    const base = new Module("base", "Base");
    expect(base.createCardHeader("Base")).toBeNull();
    expect(base.createSliderControl("X", "x", 0, 1, 0.1, 0)).toBeNull();
    const header = base.createCardHeader("Base", doc);
    expect(header.textContent).toContain("Base");
    let sliderNotified = 0;
    base.onChange = () => {
      sliderNotified++;
    };
    const slider = base.createSliderControl(
      "Amount",
      "amount",
      0,
      1,
      0.1,
      0.5,
      doc,
    );
    expect(slider.children.length).toBeGreaterThan(0);
    slider.children[1].value = "0.75";
    slider.children[1].dispatch("input", {});
    expect(base.params.amount).toBe(0.75);
    base.onParamChange();
    expect(sliderNotified).toBe(2);
    expect(base.apply([0.3, 0.4, 0.5])).toEqual([0.3, 0.4, 0.5]);
    base.enabled = false;
    expect(base.apply([0.3, 0.4, 0.5])).toEqual([0.3, 0.4, 0.5]);
    base.enabled = true;
    base.fromJSON(null);
    base.fromJSON({ enabled: false, params: { amount: 0.8 } });
    expect(base.toJSON().enabled).toBe(false);
    base.reset();
    base.updateUI();

    const brightness = new BrightnessModule({ brightness: 0.1 });
    expect(brightness.applyPixel([0.5, 0.5, 0.5])[0]).toBeCloseTo(0.6, 5);
    brightness.updateUI();
    brightness.reset();
    expect(brightness.params.brightness).toBe(0);

    const contrast = new ContrastModule({ contrast: 1.5, pivot: 0.5 });
    expect(contrast.applyPixel([0.7, 0.5, 0.3])[0]).toBeCloseTo(0.8, 5);
    contrast.updateUI();
    contrast.reset();

    const exposure = new ExposureModule({ exposure: 1 });
    expect(exposure.applyPixel([0.25, 0.25, 0.25])[0]).toBeCloseTo(0.5, 5);
    exposure.updateUI();
    exposure.reset();

    const hue = new HueModule({ hue: 120 });
    const rotated = hue.applyPixel([1, 0, 0]);
    expect(rotated[1]).toBeCloseTo(1, 3);
    expect(hue.applyPixel([2, 0.5, 0.5])[0]).toBeGreaterThanOrEqual(0);
    hue.updateUI();
    hue.reset();
    expect(hue.applyPixel([0.4, 0.5, 0.6])).toEqual([0.4, 0.5, 0.6]);

    const expHue = new ExposureHueModule({ exposure: 1, hue: 120 });
    expect(expHue.applyPixel([1, 0.2, 0.2])[1]).toBeGreaterThan(0.5);
    expHue.params.hue = 0;
    expect(expHue.applyPixel([0.25, 0.25, 0.25])[0]).toBeCloseTo(0.5, 5);
    expHue.updateUI();
    expHue.reset();

    const sat = new SaturationModule({ saturation: 0 });
    const gray = sat.applyPixel([0.9, 0.3, 0.1]);
    expect(gray[0]).toBeCloseTo(gray[1], 4);
    sat.updateUI();
    sat.reset();
    expect(sat.applyPixel([0.5, 0.3, 0.2])).toEqual([0.5, 0.3, 0.2]);

    const vib = new VibranceModule({ vibrance: 0.5 });
    const boosted = vib.applyPixel([0.6, 0.4, 0.4]);
    expect(boosted[0]).toBeGreaterThanOrEqual(boosted[1]);
    vib.params.vibrance = -0.5;
    expect(vib.applyPixel([0.6, 0.4, 0.4]).length).toBe(3);
    vib.updateUI();
    vib.reset();
    expect(vib.applyPixel([0.6, 0.4, 0.4])).toEqual([0.6, 0.4, 0.4]);

    const satVib = new SatVibranceModule({ saturation: 1.2, vibrance: 0.3 });
    expect(satVib.applyPixel([0.6, 0.4, 0.3])[0]).toBeGreaterThan(0.5);
    satVib.params.vibrance = -0.2;
    expect(satVib.applyPixel([0.6, 0.4, 0.3]).length).toBe(3);
    satVib.updateUI();
    satVib.reset();
    expect(satVib.applyPixel([0.6, 0.4, 0.3])).toEqual([0.6, 0.4, 0.3]);

    const wb = new WhiteBalanceModule({ temperature: 50, tint: -20 });
    const warm = wb.applyPixel([0.5, 0.5, 0.5]);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    wb.updateUI();
    wb.reset();

    for (const mode of ["lift", "gamma", "gain", "offset"]) {
      const cw = new ColorWheelModule({ mode, red: 0.1, green: 0, blue: -0.1 });
      const out = cw.applyPixel([0.5, 0.5, 0.5]);
      expect(out.length).toBe(3);
      cw.updateUI();
      cw.reset();
    }

    const curves = new CurvesModule({
      curves: {
        rgb: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.7 },
          { x: 1, y: 1 },
        ],
      },
    });
    expect(curves.applyPixel([0.5, 0.5, 0.5])[0]).toBeCloseTo(0.7, 3);
    curves.updateUI();
    curves.reset();

    const lutText = exportCubeFormat(
      generate3DLUTData(2, { exposure: 0.5 }),
      2,
      "Warm",
    );
    const imported = new ImportedCubeModule({ cube: lutText, weight: 1 });
    expect(imported.applyPixel([0.4, 0.4, 0.4])[0]).toBeGreaterThan(0.4);
    imported.updateUI();
    imported.reset();
    expect(imported.applyPixel([0.4, 0.4, 0.4])[0]).toBeCloseTo(0.4, 5);

    const output = new OutputModule({ exposure: 1, lutSize: 16 });
    expect(output.applyPixel([0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
    output.updateUI();
    output.reset();

    const rendererMod = new RendererModule({
      toneMapping: 4,
      toneMappingExposure: 1.25,
    });
    expect(rendererMod.applyPixel([0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
    rendererMod.fromJSON({
      params: { toneMapping: 1, toneMappingExposure: 0.9 },
    });
    expect(rendererMod.params.toneMappingExposure).toBeCloseTo(0.9, 5);
    rendererMod.updateUI();
    rendererMod.reset();
  });

  it("ColorGrading coordinates modules, LUT generation, presets, and JSON serialization", () => {
    const grading = new ColorGrading();
    grading.init({ domElement: null });
    grading.setActive(true);
    grading.onLayoutChange();
    grading.onOrientationChange();
    grading.update();
    const lut = grading.generate3DLUTData(4);
    expect(lut.length).toBe(4 * 4 * 4 * 3);

    const serialized = grading.serialize();
    expect(Array.isArray(serialized.modules)).toBe(true);
    const json = grading.toJSON();
    expect(json.active).toBe(true);

    const restored = new ColorGrading();
    restored.load(JSON.stringify(json));
    expect(restored.toJSON().active).toBe(true);
    restored.modules[0].onParamChange();
    restored.deserialize(null);
    restored.deserialize({ active: false, lutSize: 8, modules: [] });
    expect(restored.toJSON().active).toBe(false);
    grading.dispose();
    restored.dispose();
  });
});

describe("compat inspector/extensions/tsl-graph", () => {
  it("TSLGraphLoader manages graph/code registries and parses graphs and materials", async () => {
    TSLGraphLoader.clearGraphs();
    expect(TSLGraphLoader.hasGraphs()).toBe(false);

    const graph = {
      id: "g1",
      name: "EmissiveGlow",
      nodes: [{ id: "n1", type: "color", value: [1, 0.5, 0.25] }],
      edges: [],
      code: "export default () => color(1, 0.5, 0.25);",
      shaderGraph: {
        domain: "surface",
        nodes: [{ kind: "constant", type: "vec4", value: [1, 0.5, 0.25, 1] }],
        color: 0,
      },
    };
    TSLGraphLoader.setGraph("g1", graph);
    expect(TSLGraphLoader.hasGraphs()).toBe(true);
    expect(TSLGraphLoader.getGraph("g1").name).toBe("EmissiveGlow");

    TSLGraphLoader.setCodes({ g1: graph.code });
    expect(TSLGraphLoader.getCodes().g1).toContain("color(");

    TSLGraphLoader.setGraphs({ g2: { ...graph, id: "g2", name: "Tint" } });
    expect(TSLGraphLoader.getGraph("g2").name).toBe("Tint");
    TSLGraphLoader.deleteGraph("g2");
    expect(TSLGraphLoader.getGraph("g2")).toBeUndefined();

    const loader = new TSLGraphLoader();
    const parsed = loader.parse(
      JSON.stringify({
        graphs: { matA: graph },
        codes: { matA: graph.code },
      }),
    );
    expect(parsed.graphs.matA.name).toBe("EmissiveGlow");

    const mat = new MeshStandardMaterial({ color: 0xffffff });
    mat.userData.tslGraphId = "matA";
    const matResult = loader.parseMaterial(mat);
    expect(matResult.id).toBe("matA");
    const listResult = loader.parseMaterials([mat]);
    expect(listResult.length).toBe(1);

    const sceneLike = {
      traverse(cb) {
        cb({});
        cb({ material: mat });
        cb({ material: [mat] });
      },
    };
    expect(loader.parseMaterials(sceneLike).length).toBe(2);

    let loaded = null;
    loader.load(
      "data:application/json," +
        encodeURIComponent(JSON.stringify({ graphs: { d1: graph } })),
      (res) => {
        loaded = res;
      },
    );
    expect(loaded.graphs.d1.name).toBe("EmissiveGlow");

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url) =>
        String(url).includes("ok")
          ? {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ graphs: { f1: graph } }),
            }
          : { ok: false, status: 404, text: async () => "" };
      const fetched = await loader.load("https://example.test/ok.json");
      expect(fetched.graphs.f1.name).toBe("EmissiveGlow");
      let errSeen = null;
      await expect(
        loader.load(
          "https://example.test/missing.json",
          undefined,
          undefined,
          (e) => {
            errSeen = e;
          },
        ),
      ).rejects.toThrow("HTTP 404");
      expect(errSeen).toBeInstanceOf(Error);
    } finally {
      globalThis.fetch = origFetch;
    }

    TSLGraphLoader.clearGraphs();
  });

  it("opens a registered graph by its key and preserves separate source text", () => {
    const loader = new TSLGraphLoader();
    loader.parse({
      graphs: { noId: { nodes: [] }, named: { id: "named", nodes: [] } },
      codes: { noId: "no id source", named: "named source" },
    });
    try {
      const editor = new TSLGraphEditor();
      expect(editor.loadGraph("noId")?.id).toBe("noId");
      expect(editor.getCode()).toBe("no id source");
      expect(editor.loadGraph("named")?.id).toBe("named");
      expect(editor.getCode()).toBe("named source");
      expect(TSLGraphLoader.getCodes()).toMatchObject({
        noId: "no id source",
        named: "named source",
      });
    } finally {
      TSLGraphLoader.deleteGraph("noId");
      TSLGraphLoader.deleteGraph("named");
    }
  });

  it("TSLGraphEditor binds materials, loads graphs, handles commands/events/messages, and restores materials", () => {
    const editor = new TSLGraphEditor();
    editor.init({ domElement: null });
    const events = [];
    const unsubEvent = editor.onEvent("apply", (payload) =>
      events.push(payload),
    );

    const mat = new MeshStandardMaterial({ color: 0x336699 });
    editor.setMaterial(mat);
    const graph = {
      id: "hero",
      name: "HeroSurface",
      nodes: [{ id: "tint", value: [1, 0, 0] }],
      edges: [],
      code: "export default (inputs) => inputs;",
    };
    editor.loadGraph(graph);
    expect(editor.loadGraph("hero").name).toBe("HeroSurface");
    expect(editor.loadGraph("missing")).toBeNull();
    expect(editor.hasGraphs()).toBe(true);
    expect(editor.getGraph("hero").name).toBe("HeroSurface");
    expect(editor.getGraph(null)).toBeUndefined();
    expect(editor.getCode("hero")).toContain("export default");
    expect(editor.getCode(null)).toBeUndefined();
    expect(editor.getCodes().hero).toContain("export default");

    const fn = editor.getTSLFunction("hero");
    expect(typeof fn).toBe("function");
    expect(fn({ x: 1 })).toEqual({ x: 1, tint: [1, 0, 0] });
    expect(editor.getTSLFunction("missing")({ a: 2 })).toEqual({ a: 2 });

    expect(editor.apply(null)).toBe(false);
    expect(editor.apply(mat, graph)).toBe(true);
    expect(events.length).toBe(1);
    unsubEvent();

    expect(editor.command("getGraph", { id: "hero" }).name).toBe("HeroSurface");
    expect(editor.command("getCode", { id: "hero" })).toContain(
      "export default",
    );
    expect(editor.command("hasGraphs")).toBe(true);
    expect(editor.command("loadGraph", { graph }).id).toBe("hero");
    expect(editor.command("apply", { graph })).toBe(true);
    expect(editor.command("unknown")).toBeUndefined();

    const msgReplies = [];
    const unsubResp = editor.onResponse((r) => msgReplies.push(r));
    editor.onMessage({ id: "req-1", command: "getCodes" });
    editor.onResponse({ id: "fwd-1", ok: true });
    expect(msgReplies.length).toBe(2);
    expect(msgReplies[0].id).toBe("req-1");
    unsubResp();

    expect(editor.command("restoreMaterial")).toBe(true);
    expect(mat.userData.tslGraphApplied).toBeUndefined();
    editor.restoreMaterial(null);
  });
});

const redSurface = {
  domain: "surface",
  nodes: [{ kind: "constant", type: "vec4", value: [1, 0, 0, 1] }],
  color: 0,
};

describe("inspector extension regressions", () => {
  it("submits the live grade from the compatibility renderer and bypasses it on disable or disposal", async () => {
    const { SceneRenderer } = await import("../src/compat/renderer.js");
    const { Scene, PerspectiveCamera } = await import("../src/compat/three.js");
    const submitted = [];
    const native = {
      async initialize() {},
      resize() {},
      capabilities: { floatRenderTargets: true },
      render() {},
      renderEffect(pass) {
        submitted.push(pass.effect);
      },
      dispose() {},
    };
    class TestRenderer extends SceneRenderer {
      setAnimationLoop() {}
    }
    const renderer = new TestRenderer(native, {
      canvas: { width: 32, height: 32 },
    });
    await renderer.init();
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const exposure = new ExposureModule({ exposure: 1 });
    const grading = new ColorGrading([exposure]);
    try {
      grading.init({ renderer });
      grading.setActive(true);
      renderer.render(scene, camera);
      const effect = submitted.at(-1);
      expect(effect.kind).toBe("graph");
      const bytes = effect.textures.lut.source.data.slice();
      exposure.params.exposure = 0.5;
      exposure.onParamChange();
      renderer.render(scene, camera);
      expect(submitted.at(-1)).toBe(effect);
      expect(effect.textures.lut.source.data).not.toEqual(bytes);
      grading.setActive(false);
      renderer.render(scene, camera);
      expect(submitted.at(-1).kind).toBe("output-transform");
      grading.setActive(true);
      grading.dispose();
      renderer.render(scene, camera);
      expect(submitted.at(-1).kind).toBe("output-transform");
      expect(effect.textures.lut.disposed).toBe(true);
    } finally {
      grading.dispose();
      renderer.dispose();
    }
  });

  it("restores the ordered saved module stack by ID with live change callbacks", () => {
    const original = new ColorGrading([
      new BrightnessModule({ brightness: 0.25 }),
    ]);
    const restored = new ColorGrading();
    restored.load(original.serialize());
    expect(restored.modules.map((module) => module.id)).toEqual(["brightness"]);
    expect(restored.lutData[0]).toBe(0.25);
    restored.modules[0].params.brightness = 0.5;
    restored.modules[0].onParamChange();
    expect(restored.lutData[0]).toBe(0.5);
  });

  it("blends transformed color by the requested weight", () => {
    expect(
      applyColorTransform([0.25, 0.25, 0.25], { exposure: 1, weight: 0 }),
    ).toEqual([0.25, 0.25, 0.25]);
    expect(
      applyColorTransform([0.25, 0.25, 0.25], { exposure: 1, weight: 0.5 }),
    ).toEqual([0.375, 0.375, 0.375]);
  });

  it("rejects invalid LUT sizes without mutating a previously usable grade", () => {
    expect(() => generate3DLUTData(NaN)).toThrow(RangeError);
    expect(() => generate3DLUTData(2.5)).toThrow(RangeError);
    const grading = new ColorGrading();
    const original = grading.serialize();
    const samples = grading.lutData;
    expect(() => grading.load({ active: true, lutSize: 100000 })).toThrow(
      RangeError,
    );
    expect(grading.serialize()).toEqual(original);
    expect(grading.lutData).toBe(samples);
    expect(() =>
      grading.load({ modules: [{ id: "cube", params: { cube: "invalid" } }] }),
    ).toThrow();
    expect(grading.serialize()).toEqual(original);
    expect(() => grading.update()).not.toThrow();
  });

  it("rejects a malformed imported cube every time and recovers on correction", () => {
    const black = exportCubeFormat(new Float32Array(24), 2);
    const module = new ImportedCubeModule({ cube: black });
    expect(module.applyPixel([0.4, 0.4, 0.4])).toEqual([0, 0, 0]);
    module.params.cube = "invalid";
    expect(() => module.applyPixel([0.4, 0.4, 0.4])).toThrow();
    expect(() => module.applyPixel([0.4, 0.4, 0.4])).toThrow();
    module.params.cube = black;
    expect(module.applyPixel([0.4, 0.4, 0.4])).toEqual([0, 0, 0]);
  });

  it("edits the color wheel and curve by pointer and keyboard and releases listeners", () => {
    const document = createFakeDocument();
    const edits = [];
    const wheel = new ColorWheel({
      document,
      size: 100,
      onChange: (value) => edits.push(value),
    });
    const curve = new CurveEditor({
      document,
      width: 100,
      height: 100,
      onChange: (value) => edits.push(value),
    });
    const key = { key: "ArrowUp", preventDefault() {} };
    const point = {
      button: 0,
      pointerId: 1,
      clientX: 50,
      clientY: 25,
      preventDefault() {},
    };
    for (const widget of [wheel, curve]) {
      const canvas = widget.domElement;
      canvas.getBoundingClientRect = () => ({
        width: 100,
        height: 100,
        left: 0,
        top: 0,
      });
      const start = edits.length;
      canvas.dispatch("pointerdown", point);
      canvas.dispatch("pointermove", { ...point, clientY: 35 });
      canvas.dispatch("pointerup", point);
      expect(edits.length).toBeGreaterThan(start);
      const moved = edits.at(-1);
      canvas.dispatch("keydown", key);
      expect(edits.at(-1)).not.toEqual(moved);
      const count = edits.length;
      widget.dispose();
      canvas.dispatch("pointerdown", point);
      canvas.dispatch("keydown", key);
      expect(edits).toHaveLength(count);
    }
  });

  it("binds and evaluates a native surface graph and restores the rendered material", async () => {
    const { Mesh } = await import("../src/compat/mesh.js");
    const material = new MeshStandardMaterial({ color: 0xffffff });
    const mesh = new Mesh(undefined, material);
    const base = mesh.native.material;
    const editor = new TSLGraphEditor();
    expect(
      editor.apply(material, { id: "native-red", shaderGraph: redSurface }),
    ).toBe(true);
    mesh.syncResources();
    expect(mesh.native.material.graph).toEqual(redSurface);
    expect(editor.getTSLFunction("native-red")()).toEqual({
      color: [1, 0, 0, 1],
    });
    expect(() => editor.apply({ name: "unsupported" }, "native-red")).toThrow(
      /material/i,
    );
    editor.restoreMaterial(material);
    mesh.syncResources();
    expect(mesh.native.material).toBe(base);
    TSLGraphLoader.deleteGraph("native-red");
    material.dispose();
  });

  it("clears generated source when a graph is replaced without source", () => {
    const editor = new TSLGraphEditor();
    editor.loadGraph({ id: "no-source", code: "previous" });
    editor.loadGraph({ id: "no-source", nodes: [] });
    expect(editor.getCode("no-source")).toBeUndefined();
    expect(TSLGraphLoader.getCodes()["no-source"]).toBeUndefined();
    TSLGraphLoader.deleteGraph("no-source");
  });

  it("leaves graph selection and registries intact when validation fails", () => {
    const editor = new TSLGraphEditor();
    editor.loadGraph({ id: "valid", shaderGraph: redSurface });
    expect(() =>
      editor.loadGraph({
        id: "invalid",
        shaderGraph: { ...redSurface, nodes: [] },
      }),
    ).toThrow();
    expect(editor.getGraph("invalid")).toBeUndefined();
    expect(TSLGraphLoader.getGraph("invalid")).toBeUndefined();
    expect(editor.getGraph()?.id).toBe("valid");
    TSLGraphLoader.deleteGraph("valid");
  });

  it("decodes base64 data URLs and routes decoding errors to onError", async () => {
    const loader = new TSLGraphLoader();
    const errors = [];
    const onError = (error) => errors.push(error);
    const base64 = Buffer.from('{"graphs":{}}').toString("base64");
    await expect(
      Promise.resolve().then(() =>
        loader.load(
          "data:application/json;base64," + base64,
          undefined,
          undefined,
          onError,
        ),
      ),
    ).resolves.toEqual({ graphs: {}, codes: {} });
    await expect(
      Promise.resolve().then(() =>
        loader.load(
          "data:application/json;base64,!",
          undefined,
          undefined,
          onError,
        ),
      ),
    ).rejects.toThrow();
    expect(errors).toHaveLength(1);
  });

  it("snapshots graph-owned fields without cloning unrelated material data", () => {
    const editor = new TSLGraphEditor();
    const handler = () => "keep";
    const material = { userData: { handler, tslGraph: { id: "original" } } };
    expect(() => editor.setMaterial(material)).not.toThrow();
    editor.apply(material, { id: "replacement" });
    material.userData.added = true;
    editor.restoreMaterial();
    expect(material.userData).toEqual({
      handler,
      tslGraph: { id: "original" },
      added: true,
    });
    TSLGraphLoader.deleteGraph("replacement");
  });

  it("binds graph metadata even when a matched material has no userData", () => {
    TSLGraphLoader.setGraph("from-name", { id: "from-name" });
    const material = { name: "from-name" };
    expect(new TSLGraphLoader().parseMaterial(material).id).toBe("from-name");
    expect(material.userData.tslGraph.id).toBe("from-name");
    TSLGraphLoader.deleteGraph("from-name");
  });

  it("keeps custom module instances when a saved stack is restored", () => {
    class ScaledExposure extends ExposureModule {
      applyPixel(rgb) {
        return [rgb[0] * 0.5, rgb[1] * 0.5, rgb[2] * 0.5];
      }
    }
    const custom = new ScaledExposure();
    const grading = new ColorGrading([custom]);
    grading.deserialize(grading.serialize());
    expect(grading.modules[0]).toBe(custom);
    expect(grading.lutData.at(-1)).toBe(0.5);
  });

  it("edits the curve point at the pointer position before any nearer neighbor", () => {
    const edits = [];
    const curve = new CurveEditor({
      document: createFakeDocument(),
      width: 100,
      height: 100,
      onChange: (value) => edits.push(value),
    });
    curve.setCurves({
      ...curve.getCurves(),
      rgb: [
        { x: 0, y: 0 },
        { x: 0.2, y: 0.9 },
        { x: 1, y: 1 },
      ],
    });
    curve.domElement.getBoundingClientRect = () => ({
      width: 100,
      height: 100,
      left: 0,
      top: 0,
    });
    curve.domElement.dispatch("pointerdown", {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 10,
    });
    expect(edits.at(-1).rgb[0]).toEqual({ x: 0, y: 0.9 });
    expect(edits.at(-1).rgb[1]).toEqual({ x: 0.2, y: 0.9 });
    curve.dispose();
  });
});
