import {
  createBlendEffect,
  createTextureOverlayEffect,
  createCopyEffect,
  createDepthVisualizationEffect,
  RenderTarget,
  type ScreenEffect,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/composite-depth-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const width = 4,
    height = 2;
  const source = new RenderTarget({ width, height, depth: false }),
    second = new RenderTarget({ width, height, depth: false }),
    output = new RenderTarget({
      width,
      height,
      format: "rgba16float",
      depth: false,
    });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  const colors: [number, number, number, number][] = [
    [0, 1, 1, 0],
    [0, 0, 1, 1],
    [64 / 255, 153 / 255, 26 / 255, 204 / 255],
    [1, 26 / 255, 179 / 255, 51 / 255],
  ];
  function fill(result: RenderTarget, offset: number) {
    const views = colors.map((_, i) => ({
      ...view,
      id: String(i),
      x: i / width,
      width: 1 / width,
      clearColor: colors[(i + offset) % width],
    }));
    native.render(scene, views, undefined, result);
  }
  const frames: { name: string; error: number; pixels: number[] }[] = [];
  async function compare(name: string, effect: ScreenEffect, overlay = false) {
    native.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: output,
      effect,
    });
    if (overlay) {
      fill(source, 0);
    }
    const actual = new Float32Array(await native.readPixels(output)),
      oracle = new Float32Array(width * height * 4);
    oracle.set(r187("oracle"));
    frames.push({
      name,
      error: Math.max(...actual.map((v, i) => Math.abs(v - oracle[i]))),
      pixels: [...actual.slice(0, 8)],
    });
  }
  try {
    fill(source, 0);
    fill(second, 2);
    for (const opacity of [0, 0.375, 1]) {
      await compare("copy", createCopyEffect(opacity));
    }
    for (const [progress, opacity] of [
      [0, 0.7],
      [0.35, 0.4],
      [1, 0.7],
      [1.2, 1],
    ]) {
      await compare(
        "blend",
        createBlendEffect(second.colorTexture, progress, opacity),
      );
    }
    for (const opacity of [0, 0.375, 1, 1.25]) {
      await compare(
        "texture overlay",
        createTextureOverlayEffect(second.colorTexture, opacity),
        true,
      );
    }
    for (const encoding of ["red", "rgba"] as const)
      for (const reversedDepth of [false, true]) {
        await compare(
          encoding + (reversedDepth ? " reversed" : " forward"),
          createDepthVisualizationEffect({
            encoding,
            reversedDepth,
            opacity: 0.625,
          }),
        );
      }
    return frames;
  } finally {
    for (const resource of [source, second, output, native]) resource.dispose();
  }
}
declare global {
  interface Window {
    compositeDepthProbe: typeof probe;
  }
}
window.compositeDepthProbe = probe;
document.body.dataset.compositeDepth = "ready";
