import {
  createGaussianBloomPasses,
  MultiscaleBloomPass,
  RenderTarget,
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
import recording from "./recorded/multiscale-bloom-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const n = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await n.initialize({ canvas: document.createElement("canvas") });
  const bloom = new MultiscaleBloomPass();
  const src = new RenderTarget({
      width: 64,
      height: 32,
      format: "rgba16float",
      depth: false,
    }),
    out = new RenderTarget({
      width: 64,
      height: 32,
      format: "rgba16float",
      depth: false,
    });
  const tmp = () =>
    new RenderTarget({
      width: 1,
      height: 1,
      format: "rgba16float",
      depth: false,
    });
  const horizontal = tmp(),
    vertical = tmp();
  const scene = new Scene(),
    v = createFullscreenViewport(new OrthographicCamera());
  const frames = [];
  try {
    for (const [w, h, radius, threshold, strength] of [
      [64, 32, 0, 0.5, 1],
      [33, 19, 1, 0.05, 0.7],
      [64, 32, 0.3, 2, 0.5],
      [64, 32, -1, 4, 1],
      [33, 19, -1, 1, 0.4],
    ]) {
      src.resize(w, h);
      out.resize(w, h);
      const rects = [
        { x: 0, width: w, color: [0.01, 0.02, 0.04, 0.2] as const },
        {
          x: Math.floor(w / 4),
          width: 4,
          color: [2, 0.5, 0.25, 0.75] as const,
        },
        { x: Math.floor(w * 0.7), width: 2, color: [0.2, 1, 2, 0.25] as const },
      ];
      n.render(
        scene,
        rects.map((rect, i) => ({
          ...v,
          id: String(i),
          x: rect.x / w,
          width: rect.width / w,
          clearColor: [...rect.color] as [number, number, number, number],
        })),
        undefined,
        src,
      );
      bloom.strength = strength;
      bloom.radius = radius;
      bloom.threshold = threshold;
      for (let i = 0; i < 5; i++) {
        bloom.tints[i] = [1 - i / 6, 0.3 + i / 7, 0.2 + i / 5];
      }
      if (radius < 0) {
        horizontal.resize(w, h);
        vertical.resize(w, h);
        for (const pass of createGaussianBloomPasses({
          source: src,
          horizontal,
          vertical,
          target: out,
          sigma: threshold,
          strength,
        }))
          n.renderEffect(pass);
      } else {
        bloom.render(n, src, out);
      }
      const actual = new Float32Array(await n.readPixels(out));
      const expected = r187("expected");
      frames.push({
        error: Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
        halo: actual[0],
        expected: expected[0],
      });
    }
  } finally {
    for (const resource of [bloom, src, out, horizontal, vertical, n])
      resource.dispose();
  }
  return frames;
}
declare global {
  interface Window {
    multiscaleBloomProbe: typeof probe;
  }
}
window.multiscaleBloomProbe = probe;
document.body.dataset.multiscaleBloom = "ready";
