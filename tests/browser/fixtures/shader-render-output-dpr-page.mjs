import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget, shaderRenderOutput } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  RENDER_OUTPUT_CLEAR,
  RENDER_OUTPUT_SWATCHES,
} from "./shader-render-output-dpr-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-render-output-dpr-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const [SWATCH_A, SWATCH_B] = RENDER_OUTPUT_SWATCHES;

/**
 * The two-swatch colour both engines tone map. r187's `lessThan(...).select`
 * and the fourJS `compare("<").choose` both yield exactly 0 or 1 per fragment,
 * so the split lands on the same side of u = 0.5 on both sides.
 *
 * The r187 side is recorded in `recorded/shader-render-output-dpr-page.json`.
 * It drew `RenderOutputNode` and `renderOutput` from `three/tsl`.
 */
function nativeGraph() {
  const b = new ShaderGraphBuilder("screen");
  const color = b
    .viewportUV()
    .swizzle("x")
    .compare("<", 0.5)
    .choose(b.vec4(...SWATCH_A), b.vec4(...SWATCH_B));
  b.output.color = shaderRenderOutput(b, color, {
    toneMapping: "reinhard",
    outputColorSpace: "srgb",
  });
  return b.graph();
}

/**
 * The r187 spellings under test: the factory, the class, and the factory with
 * its two trailing arguments swapped. The swapped row is a negative control:
 * r187 reads a colour-space string as a tone operator there, so it must not
 * match the CPU tone curve.
 */
const paths = ["renderOutput", "RenderOutputNode", "reversed"];

/**
 * Pixel ratio 2 is the pass this comparison exists for, so it runs first and
 * both renderers are put at ratio 2 before anything is drawn: the r187 WebGPU
 * backend sizes its surface on the first render and keeps the ratio it saw.
 */
const passes = [
  { dpr: 2, w: 8, h: 4, rect: { x: 1, y: 1, width: 4, height: 2 } },
  { dpr: 1, w: 6, h: 4, rect: { x: 1, y: 1, width: 4, height: 2 } },
];

window.shaderRenderOutputDprProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene();
  const view = createFullscreenViewport(new OrthographicCamera());
  const nativeCanvas = document.createElement("canvas");
  const rows = [];
  try {
    await native.initialize({ canvas: nativeCanvas });
    native.resize(8, 8, passes[0].dpr);
    native.render(blank, [view], undefined, source);
    for (const pass of passes) {
      const { w, h, rect } = pass;
      native.resize(8, 8, pass.dpr);
      for (const path of paths) {
        const graph = nativeGraph();
        const target = new RenderTarget({ width: w, height: h });
        try {
          const drawn = r187(path);
          native.render(
            blank,
            [{ ...view, clearColor: RENDER_OUTPUT_CLEAR }],
            undefined,
            target,
          );
          // The clear colour as this backend actually stores it, so the check
          // never has to guess at rounding.
          const cleared = [
            ...new Uint8Array(await native.readPixels(target)).slice(0, 3),
          ];
          native.renderEffect({
            kind: "effect",
            source: source.colorTexture,
            target,
            rect,
            effect: { kind: "graph", graph },
          });
          rows.push({
            path,
            dpr: pass.dpr,
            w,
            h,
            rect,
            ratio: drawn.ratio,
            // The drawing buffers themselves, not the reported ratio: a
            // `setPixelRatio` that only stored the number would still satisfy
            // `ratio === dpr`, so the check also asserts these doubled.
            refW: drawn.width,
            refH: drawn.height,
            nativeW: nativeCanvas.width,
            nativeH: nativeCanvas.height,
            clear: cleared,
            reference: drawn.pixels,
            actual: [...new Uint8Array(await native.readPixels(target))],
          });
        } finally {
          target.dispose();
        }
      }
    }
    return rows;
  } finally {
    source.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderRenderOutputDpr = "ready";
