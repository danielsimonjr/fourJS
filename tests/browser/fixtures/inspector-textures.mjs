import { FrameTimelineInspector, TextureInspector } from "fourJS/diagnostics";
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
import * as T from "three/webgpu";
import { texture } from "three/tsl";
import { Viewer } from "three/addons/inspector/tabs/Viewer.js";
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
  await renderer.initialize({ canvas: document.createElement("canvas") });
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
  timeline.beginFrame(1, 1 / 60);
  const previewRenderer = {
    render: (...args) =>
      timeline.pass("preview", renderer, () => renderer.render(...args)),
    renderEffect: (...args) =>
      timeline.pass("output", renderer, () => renderer.renderEffect(...args)),
    readPixels: (...args) => renderer.readPixels(...args),
  };
  const view = new TextureInspector(
    document.querySelector("#native"),
    previewRenderer,
    size,
    size,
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
  oracleTarget.dispose();
  const canvas = document.querySelector("#native canvas");
  window.textureInspection = {
    reference: ref,
    firstPass: timeline.frames[0].calls[0],
    pixels: () => read(canvas),
    refresh: () => view.refresh(),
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
      three.dispose();
      rt.dispose();
      source.dispose();
      renderer.dispose();
    },
  };
};
