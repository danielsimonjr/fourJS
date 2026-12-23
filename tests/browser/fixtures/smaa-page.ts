import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/smaa-page.json" with { type: "json" };
import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget, Texture, SmaaPass } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerEffectPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

function image(width: number, height: number) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = 4 * (y * width + x),
        lit =
          y < 0.48 * x + 1 ||
          (x > 6 && x < 13 && y > 12 && y < 22) ||
          (x > 28 && y > 19 && (x + y) % 2 === 0);
      data.set(lit ? [249, 38, 89, 221] : [23, 151, 202, 61], p);
    }
  return data;
}
async function probe(
  backend: "webgl" | "webgpu",
  width: number,
  height: number,
) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r187 = recordedPage(recording).inOrder(`${backend} ${width}x${height}`);
  const data = image(width, height);
  // The edge, weight and color targets of r187's SMAAPass.
  const expected = r187("stages");
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(width, height);
  const make = (format: "rgba8" | "rgba16float" = "rgba8") =>
    new RenderTarget({ width, height, format, depth: false });
  const source = make(),
    edges = make("rgba16float"),
    weights = make("rgba16float"),
    target = make(),
    pass = new SmaaPass();
  const texture = new Texture({
    width,
    height,
    data,
    role: "data",
    filter: "nearest",
  });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("image");
  try {
    r.renderEffect({
      kind: "effect",
      source: target.colorTexture,
      target: source,
      effect: { kind: "graph", graph: b.graph(), textures: { image: texture } },
    });
    for (const p of pass.createPasses({ source, edges, weights, target }))
      r.renderEffect(p);
    const read = async () => new Uint8Array(await r.readPixels(target));
    const color = await read();
    const copy = async (t: RenderTarget) => {
      r.renderEffect({
        kind: "effect",
        source: t.colorTexture,
        target,
        effect: { kind: "copy" },
      });
      return read();
    };
    const results = [await copy(edges), await copy(weights), color];
    return results.map((result, i) => {
      const wanted = expected[i];

      let maxError = 0,
        changed = 0,
        nonzero = 0,
        worst = 0;
      for (let j = 0; j < result.length; j++) {
        const error = Math.abs(result[j] - wanted[j]);
        if (error > maxError) {
          maxError = error;
          worst = j;
        }
        if (error > 1) changed++;
        if (wanted[j] !== 0) nonzero++;
      }
      return {
        maxError,
        changed,
        nonzero,
        worst,
        actual: result[worst],
        expected: wanted[worst],
        smoothed:
          i === 2
            ? result.filter((v, j) => j % 4 === 0 && v !== 249 && v !== 23)
                .length
            : 0,
      };
    });
  } finally {
    for (const t of [source, edges, weights, target]) t.dispose();
    texture.dispose();
    pass.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    smaaProbe: typeof probe;
  }
}
window.smaaProbe = probe;
document.body.dataset.smaa = "ready";
