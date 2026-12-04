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
import * as T from "three/webgpu";
import { RenderOutputNode, renderOutput, vec4, viewportUV } from "three/tsl";
import {
  RENDER_OUTPUT_CLEAR,
  RENDER_OUTPUT_SWATCHES,
} from "./shader-render-output-dpr-expected.mjs";

const [SWATCH_A, SWATCH_B] = RENDER_OUTPUT_SWATCHES;

/**
 * The two-swatch colour both engines tone map. r187's `lessThan(...).select`
 * and the fourJS `compare("<").choose` both yield exactly 0 or 1 per fragment,
 * so the split lands on the same side of u = 0.5 on both sides.
 *
 * Every r187 node below comes from `three/tsl`. `three/src/nodes/display/
 * RenderOutputNode.js` resolves to a **second module graph** whose default
 * export is not the same class as `three/tsl`'s `RenderOutputNode`, so a page
 * that mixes the two carries two copies of three's node core. That is what made
 * the old `screen-coordinate-page.ts` probe read black from the second draw on:
 * `Node.build()` recursed until the stack overflowed. Importing from
 * `three/tsl` — the entry point the pinned renderer is built from — keeps one
 * node core, and is the harness fix this comparison exists to make.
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
    premultipliedAlpha: false,
  });
  return b.graph();
}

function referenceColor() {
  return viewportUV.x
    .lessThan(0.5)
    .select(vec4(...SWATCH_A), vec4(...SWATCH_B));
}

/**
 * `path` picks the r187 spelling under test: the factory, the class, or the
 * factory with its two trailing arguments swapped. The swapped row is a
 * negative control — r187 reads a colour-space string as a tone operator there,
 * so it must not match the CPU tone curve.
 */
const referenceNode = (path) => {
  const color = referenceColor();
  if (path === "RenderOutputNode")
    return new RenderOutputNode(color, T.ReinhardToneMapping, T.SRGBColorSpace);
  if (path === "reversed")
    return renderOutput(color, T.SRGBColorSpace, T.ReinhardToneMapping);
  return renderOutput(color, T.ReinhardToneMapping, T.SRGBColorSpace);
};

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
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene();
  const view = createFullscreenViewport(new OrthographicCamera());
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2);
  const nativeCanvas = document.createElement("canvas");
  const rows = [];
  try {
    await native.initialize({ canvas: nativeCanvas });
    await ref.init();
    ref.outputColorSpace = T.LinearSRGBColorSpace;
    native.resize(8, 8, passes[0].dpr);
    ref.setPixelRatio(passes[0].dpr);
    native.render(blank, [view], undefined, source);
    for (const pass of passes) {
      const { w, h, rect } = pass;
      native.resize(8, 8, pass.dpr);
      ref.setPixelRatio(pass.dpr);
      for (const path of paths) {
        const graph = nativeGraph();
        const mat = new T.MeshBasicNodeMaterial({
          depthTest: false,
          depthWrite: false,
        });
        mat.fragmentNode = vec4(referenceNode(path));
        const mesh = new T.Mesh(quad, mat);
        scene.add(mesh);
        const target = new RenderTarget({ width: w, height: h });
        const rt = new T.RenderTarget(w, h, { type: T.HalfFloatType });
        rt.texture.colorSpace = T.NoColorSpace;
        try {
          rt.viewport.set(
            rect.x,
            h - rect.y - rect.height,
            rect.width,
            rect.height,
          );
          ref.setRenderTarget(rt);
          ref.render(scene, cam);
          const raw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
          const reference = [];
          for (let y = 0; y < h; y++) {
            const rowY = gpu ? h - 1 - y : y;
            for (let x = 0; x < w; x++)
              for (let c = 0; c < 4; c++)
                reference.push(
                  T.DataUtils.fromHalfFloat(raw[4 * (rowY * w + x) + c]),
                );
          }
          ref.setRenderTarget(null);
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
            ratio: ref.getPixelRatio(),
            // The drawing buffers themselves, not the reported ratio: a
            // `setPixelRatio` that only stored the number would still satisfy
            // `ratio === dpr`, so the check also asserts these doubled.
            refW: ref.domElement.width,
            refH: ref.domElement.height,
            nativeW: nativeCanvas.width,
            nativeH: nativeCanvas.height,
            clear: cleared,
            reference,
            actual: [...new Uint8Array(await native.readPixels(target))],
          });
        } finally {
          scene.remove(mesh);
          mat.dispose();
          target.dispose();
          rt.dispose();
        }
      }
    }
    return rows;
  } finally {
    source.dispose();
    native.dispose();
    quad.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderRenderOutputDpr = "ready";
