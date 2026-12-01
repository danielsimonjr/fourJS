import { inspectorDataFrames } from "./inspector-integer-textures.mjs";
import {
  FrameTimelineInspector,
  MemoryInspector,
  PerformanceInspector,
  TextureInspector,
} from "fourJS/diagnostics";
import { Texture, RenderTarget, createRenderStatistics } from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { ShaderGraphBuilder } from "@fourjs/materials";
import * as T from "three/webgpu";
import { texture, uniform, uv, vec4 } from "three/tsl";
import { Viewer } from "three/addons/inspector/tabs/Viewer.js";
import { Performance as ThreePerformance } from "three/addons/inspector/tabs/Performance.js";
import { Memory as ThreeMemory } from "three/addons/inspector/tabs/Memory.js";
const size = 16,
  rgba = new Uint8Array([
    80, 20, 130, 0, 0, 255, 40, 100, 30, 80, 220, 0, 40, 60, 120, 255, 255, 0,
    0, 0, 100, 230, 100, 35, 170, 50, 60, 90, 255, 255, 20, 255,
  ]);
const read = (canvas) => {
  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const ctx = out.getContext("2d");
  ctx.drawImage(canvas, 0, 0, size, size);
  return Array.from(ctx.getImageData(0, 0, size, size).data);
};
window.startTextureInspector = async (useGpu) => {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = useGpu ? new WebgpuRenderer() : new WebglRenderer();
  const displayCanvas = document.createElement("canvas");
  await renderer.initialize({ canvas: displayCanvas });
  const source = new Texture({
    width: 4,
    height: 2,
    data: rgba,
    colorSpace: "linear",
    filter: "nearest",
  });
  const rt = new RenderTarget({ width: 3, height: 3 });
  const timeline = new FrameTimelineInspector(document.body);
  renderer.statistics = createRenderStatistics();
  timeline.start();
  timeline.observe(renderer, ["render", "renderEffect"], renderer);
  if (!useGpu)
    timeline.observe(displayCanvas.getContext("webgl2"), [
      "drawElements",
      "drawArrays",
      "drawElementsInstanced",
      "drawArraysInstanced",
    ]);
  const viewport = document.createElement("div");
  viewport.style.cssText = "position:relative;width:16px;height:16px";
  document.body.append(viewport);
  const view = new TextureInspector(
    document.querySelector("#native"),
    renderer,
    size,
    size,
    viewport,
  );
  const fill = (color) =>
    renderer.render(
      new Scene(),
      [
        {
          ...createFullscreenViewport(new OrthographicCamera()),
          clearColor: color,
        },
      ],
      undefined,
      rt,
    );
  fill([0, 1, 0, 0]);
  timeline.beginFrame(1, 1 / 60);
  view.add("Material / Albedo", source);
  view.add("Scene / Color", rt.colorTexture);
  await view.refresh();
  timeline.stop();
  const three = new T.WebGPURenderer({
    forceWebGL: true,
    alpha: true,
    antialias: false,
  });
  await three.init();
  const data = new T.DataTexture(rgba, 4, 2, T.RGBAFormat);
  data.magFilter = T.NearestFilter;
  data.minFilter = T.NearestFilter;
  data.needsUpdate = true;
  const viewer = new Viewer(),
    node = {
      id: 1,
      getName: () => "Material/Albedo",
      node: texture(data),
      callback: null,
    };
  const info = viewer.getCanvasDataByNode(three, node);
  info.canvasTarget.setPixelRatio(1);
  info.canvasTarget.setSize(size, size);
  info.canvasAspect.value = 1;
  three.outputColorSpace = T.LinearSRGBColorSpace;
  const oracleTarget = new T.RenderTarget(size, size, {
    type: T.UnsignedByteType,
  });
  three.setRenderTarget(oracleTarget);
  info.quad.render(three);
  const buffer = await three.readRenderTargetPixelsAsync(
    oracleTarget,
    0,
    0,
    size,
    size,
  );
  const ref = Array.from(buffer);
  const graph = new ShaderGraphBuilder("screen"),
    uniforms = { gain: 0.2 };
  graph.output.color = graph.vec4(
    graph.uv().swizzle("x"),
    graph.uniform("gain", "float"),
    0.4,
    0.1,
  );
  const graphSource = new RenderTarget({
    width: size,
    height: size,
    depth: false,
  });
  view.addGraph(
    "Shader / Gradient",
    { kind: "graph", graph: graph.graph(), uniforms },
    graphSource.colorTexture,
  );
  const gain = uniform(0.2);
  three.outputColorSpace = T.SRGBColorSpace;
  const graphInfo = viewer.getCanvasDataByNode(three, {
    id: 2,
    getName: () => "Shader/Gradient",
    node: vec4(uv().x, gain, 0.4, 0.1),
    callback: null,
  });
  three.outputColorSpace = T.LinearSRGBColorSpace;
  three.setSize(size, size);
  const canvas = document.querySelector("#native canvas");
  window.textureInspection = {
    reference: ref,
    firstPass: timeline.frames[0].calls[0],
    operations: timeline.frames[0].calls.map((call) => ({
      method: call.method,
      depth: call.depth ?? 0,
    })),
    pixels: () => read(canvas),
    inspectorDataFrames: () =>
      inspectorDataFrames(view, renderer, () => read(canvas), useGpu),
    refresh: () => view.refresh(),
    timingSamples() {
      const host = document.createElement("div"),
        panel = new PerformanceInspector(host),
        records = [];
      for (const [fps, cpu, gpu] of [
        [50, 0.01, 0.032],
        [25, 0.0075, 0.002],
        [60, 0.02, null],
      ]) {
        const ref = new ThreePerformance(),
          data = new Map();
        const outer = {
          name: "Scene",
          cpuSeconds: 0.005,
          gpuSeconds: gpu === null ? undefined : 0.009,
          children: [
            {
              name: "Draw",
              cpuSeconds: 0.002,
              gpuSeconds: gpu === null ? undefined : 0.015,
            },
          ],
        };
        const frame = {
          cpu: cpu * 1000,
          gpu: (gpu ?? 0) * 1000,
          deltaTime: 1000 / fps,
          miscellaneous: 0,
          children: [],
        };
        function pass(source, parent) {
          const stat = {
            cid: data.size + 1,
            name: source.name,
            parent,
            children: [],
            gpuNotAvailable: source.gpuSeconds === undefined,
          };
          parent.children.push(stat);
          data.set(stat.cid, {
            cpu: source.cpuSeconds * 1000,
            gpu: (source.gpuSeconds ?? 0) * 1000,
          });
          for (const child of source.children ?? []) pass(child, stat);
        }
        pass(outer, frame);
        const inspector = {
          fps,
          getRenderer: () => ({ backend: { hasTimestamp: gpu !== null } }),
          getStatsData: (id) => data.get(id),
        };
        ref.updateGraph(inspector, frame);
        ref.updateText(inspector, frame);
        panel.sample({ cpuFrameTime: cpu, gpuFrameTime: gpu ?? NaN }, 1 / fps, [
          outer,
        ]);
        const actual = [...host.querySelectorAll("tbody tr")].map((row) =>
          [...row.querySelectorAll("td")].map((c) =>
            c.textContent.replace("—", "-"),
          ),
        );
        const expected = [
          ref.frameStats,
          ...[...data.values()].map((entry) => entry.item),
        ].map((row) => row.data.slice(1).map((el) => el.textContent));
        const series = ["fps", "cpu", "gpu"];
        records.push({
          actual,
          expected,
          graph: series.map((s) => panel.history(s).at(-1)),
          refGraph: series.map((s) => ref.graph.lines[s].points.at(-1)),
        });
      }
      panel.dispose();
      return records;
    },
    memorySamples() {
      const memoryHost = document.createElement("div"),
        panel = new MemoryInspector(memoryHost),
        reference = new ThreeMemory(),
        inspector = { getRenderer: () => three };
      const capture = () => {
        const sample = panel.sample();
        reference.updateText(inspector);
        reference.updateGraph(inspector);
        return {
          native: [sample.textures, sample.textureBytes, panel.history.at(-1)],
          ref: [
            Number(reference.textures.data[1].textContent),
            three.info.memory.texturesSize,
            reference.graph.lines.total.points.at(-1),
          ],
        };
      };
      const rows = [capture()];
      const allocate = (w, h) => {
        const data = new Uint8Array(w * h * 4),
          native = new Texture({ width: w, height: h, data }),
          other = new T.DataTexture(data, w, h);
        other.generateMipmaps = false;
        other.needsUpdate = true;
        three.initTexture(other);
        return () => {
          native.dispose();
          other.dispose();
        };
      };
      const first = allocate(4, 2);
      rows.push(capture());
      const second = allocate(8, 8);
      rows.push(capture());
      first();
      rows.push(capture());
      second();
      rows.push(capture());
      panel.dispose();
      return rows.map(({ native, ref }) => ({
        actual: native.map((v, i) => v - rows[0].native[i]),
        expected: ref.map((v, i) => v - rows[0].ref[i]),
      }));
    },
    async displayFrames() {
      three.domElement.style.cssText = "width:16px;height:16px";
      document.body.append(three.domElement);
      viewer.profiler = {
        inspector: { getRenderer: () => three },
        domElement: document.body,
        panel: document.createElement("div"),
      };
      const slider = document.querySelector('[aria-label="Split position"]'),
        frames = [];
      await view.select("Material / Albedo");
      for (const [mode, cut] of [
        ["split", 0.5],
        ["split", 0.25],
        ["fullscreen", 0],
      ]) {
        await view.setDisplay(mode);
        if (mode === "split") {
          slider.value = String(cut * 100);
          slider.dispatchEvent(new Event("input"));
        }
        if (viewer.splitActive) viewer.stopSplitMode();
        viewer.splitFullscreen = mode === "fullscreen";
        three.outputColorSpace = T.SRGBColorSpace;
        viewer.startSplitMode(info);
        viewer.splitUniforms.splitX.value = cut;
        three.outputColorSpace = T.LinearSRGBColorSpace;
        three.setClearColor(0, 0);
        three.setRenderTarget(oracleTarget);
        three.clear();
        viewer.splitQuad.render(three);
        const expected = Array.from(
          await three.readRenderTargetPixelsAsync(
            oracleTarget,
            0,
            0,
            size,
            size,
          ),
        );
        frames.push({
          actual: read(viewport.querySelector("canvas")),
          expected,
        });
      }
      viewer.stopSplitMode();
      await view.setDisplay("preview");
      return frames;
    },
    async graphFrames() {
      const frames = [];
      await view.select("Shader / Gradient");
      for (const value of [0.2, 0.7]) {
        uniforms.gain = gain.value = value;
        await view.refresh();
        three.setRenderTarget(oracleTarget);
        graphInfo.quad.render(three);
        graphInfo.rttNode.updateBefore({ renderer: three });
        graphInfo.quad.render(three);
        const expected = Array.from(
          await three.readRenderTargetPixelsAsync(
            oracleTarget,
            0,
            0,
            size,
            size,
          ),
        );
        frames.push({ actual: read(canvas), expected });
      }
      return frames;
    },
    async change() {
      fill([0, 0, 1, 0]);
      await view.refresh();
    },
    async remove() {
      view.remove("Scene / Color");
      await view.refresh();
    },
    dispose() {
      timeline.dispose();
      view.dispose();
      viewer.dispose();
      data.dispose();
      oracleTarget.dispose();
      graphSource.dispose();
      three.dispose();
      rt.dispose();
      source.dispose();
      renderer.dispose();
    },
  };
};
