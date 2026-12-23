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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-textures.json" with { type: "json" };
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
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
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
  const reference = r187("preview");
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
  const canvas = document.querySelector("#native canvas");
  window.textureInspection = {
    reference,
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
        const { expected, refGraph } = r187("timing");
        panel.sample({ cpuFrameTime: cpu, gpuFrameTime: gpu ?? NaN }, 1 / fps, [
          outer,
        ]);
        const actual = [...host.querySelectorAll("tbody tr")].map((row) =>
          [...row.querySelectorAll("td")].map((c) =>
            c.textContent.replace("—", "-"),
          ),
        );
        const series = ["fps", "cpu", "gpu"];
        records.push({
          actual,
          expected,
          graph: series.map((s) => panel.history(s).at(-1)),
          refGraph,
        });
      }
      panel.dispose();
      return records;
    },
    memorySamples() {
      const memoryHost = document.createElement("div"),
        panel = new MemoryInspector(memoryHost);
      const capture = () => {
        const sample = panel.sample();
        return {
          native: [sample.textures, sample.textureBytes, panel.history.at(-1)],
          expected: r187("memory"),
        };
      };
      const rows = [capture()];
      const allocate = (w, h) => {
        const data = new Uint8Array(w * h * 4),
          native = new Texture({ width: w, height: h, data });
        return () => {
          native.dispose();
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
      return rows.map(({ native, expected }) => ({
        actual: native.map((v, i) => v - rows[0].native[i]),
        expected: expected.map((v, i) => v - rows[0].expected[i]),
      }));
    },
    async displayFrames() {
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
        const expected = r187(`display ${mode} ${cut}`);
        frames.push({
          actual: read(viewport.querySelector("canvas")),
          expected,
        });
      }
      await view.setDisplay("preview");
      return frames;
    },
    async graphFrames() {
      const frames = [];
      await view.select("Shader / Gradient");
      for (const value of [0.2, 0.7]) {
        uniforms.gain = value;
        await view.refresh();
        const expected = r187(`graph ${value}`);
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
      graphSource.dispose();
      rt.dispose();
      source.dispose();
      renderer.dispose();
    },
  };
};
