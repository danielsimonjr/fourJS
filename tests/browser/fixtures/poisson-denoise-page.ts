import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  createPoissonDenoisePass,
  Mesh,
  Texture,
  RenderTarget,
} from "@fourjs/render";
import {
  WebglRenderer,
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
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/poisson-denoise-page.json" with { type: "json" };
const recorded = recordedPage(recording);

async function probe(gpu: boolean, reversed: boolean) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"}${reversed ? " reversed" : ""}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const w = 32,
    h = 16,
    source = new RenderTarget({ width: w, height: h, depthTexture: true }),
    target = new RenderTarget({ width: w, height: h });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 1,
      bottom: -1,
      near: 1,
      far: 10,
    }),
    geo = planeGeometry({ width: 2, height: 2 }),
    m = new UnlitMaterial(),
    left = new Mesh(geo, m),
    right = new Mesh(geo, m);
  left.position.set(-1, 0, -3);
  right.position.set(1, 0, -3);
  scene.add(left, right, camera);
  const signal = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const x = i % w,
      delta = (x % 2) * 24;
    signal.set(
      x < w / 2
        ? [32 + delta, 100 + delta, 50 + delta, 255]
        : [200 + delta, 20 + delta, 150 + delta, 255],
      i * 4,
    );
  }
  const tex = (data: Uint8Array, width = w, height = h) =>
    new Texture({ width, height, data, role: "data", filter: "nearest" });
  const sourceSignal = tex(signal),
    noiseBytes = Uint8Array.of(64, 19, 37, 255),
    noise = tex(noiseBytes, 1, 1);
  const results = [];
  try {
    for (const mode of ["plain", "normal", "depth"]) {
      right.position.set(1, 0, mode === "depth" ? -5 : -3);
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(camera)], undefined, source);
      const normals = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const rhs = i % w >= w / 2;
        normals.set(
          rhs && mode === "normal"
            ? [255, 128, 128, 255]
            : [128, 128, 255, 255],
          i * 4,
        );
      }
      const normal = tex(normals);
      try {
        const expected = r187(mode);
        r.renderEffect(
          createPoissonDenoisePass({
            source,
            signal: sourceSignal,
            normals: normal,
            camera,
            noise,
            noiseChannel: 1,
            depthPhi: 0.15,
            target,
          }),
        );
        const actual = new Uint8Array(await r.readPixels(target));
        const edge = (w * (h / 2) + 15) * 4,
          interior = (w * (h / 2) + 6) * 4;
        let max = 0;
        for (let i = 0; i < actual.length; i++)
          max = Math.max(max, Math.abs(actual[i] - expected[i]));
        results.push({
          mode,
          max,
          edge: actual[edge],
          interior: [actual[interior], actual[interior + 4]],
        });
      } finally {
        normal.dispose();
      }
    }
  } finally {
    noise.dispose();
    sourceSignal.dispose();
    geo.dispose();
    m.dispose();
    source.dispose();
    target.dispose();
    r.dispose();
  }
  return results;
}
declare global {
  interface Window {
    poissonProbe: typeof probe;
  }
}
window.poissonProbe = probe;
document.body.dataset.poisson = "ready";
