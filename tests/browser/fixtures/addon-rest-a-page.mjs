import {
  createBleachBypassEffect,
  createBlendEffect,
  createCopyEffect,
  createDepthVisualizationEffect,
  createKaleidoscopeEffect,
  createLuminosityHighPassEffect,
  createMirrorEffect,
  createRgbShiftEffect,
  createSepiaEffect,
  createVignetteEffect,
  RenderTarget,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  Scene,
} from "@fourjs/scene";
import {
  CLEAR,
  HEIGHT,
  REST_A_ROWS,
  TEXELS,
  WIDTH,
  bleachImage,
  blendPairTexel,
  rowSource,
  sourceImage,
} from "./addon-rest-a-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-rest-a-page.json" with { type: "json" };

/**
 * The ten r187 screen-space add-on modules of #1409d-a, each drawn by fourJS
 * and compared with the texels that r187 drew over the same source image, at
 * two values of every non-texture uniform.
 *
 * ## Geometry of a row
 *
 * The default source is the 8 x 4 `rgba16float` palette image the film family
 * introduced; fourJS paints it by clearing one full-screen viewport per texel,
 * and r187 sampled the identical image out of a half-float `DataTexture`. The
 * `BleachBypassShader` rows draw a second, brighter flat source whose
 * luminance crosses the shader's `0.45` pivot — the palette image never
 * reaches it — and the `BlendShader` rows add the palette's channel-rotated
 * twin as the shader's second input. Neither side uploaded a normalised
 * 8-bit image or read back through an RGBA8 target.
 *
 * The destination is cleared to {@link CLEAR} before every row draws, so
 * "this row is off the clear colour" is an assertion about a drawn frame
 * rather than about an empty framebuffer.
 *
 * ## One row schedule
 *
 * {@link REST_A_ROWS} is imported from the oracle file, so the uniforms this
 * page draws and the uniforms the CPU predicts cannot drift apart. Each row
 * names the r187 uniform that the recorded pass wrote; {@link nativeEffect}
 * holds the fourJS factory call that implements it.
 */

const SOURCE_IMAGE = sourceImage();
const BLEACH_IMAGE = bleachImage();
const SECOND_IMAGE = (() => {
  const texels = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) texels.push(blendPairTexel(bx, by));
  return texels;
})();

/** The mirror side index r187's `side` uniform names, as fourJS spells it. */
const MIRROR_SIDES = ["left", "right", "top", "bottom"];

/** The fourJS graph effect each row's module and settings produce. */
function nativeEffect(row, sources) {
  const s = row.settings;
  switch (row.module) {
    case "BleachBypassShader":
      return createBleachBypassEffect(s.opacity);
    case "BlendShader":
      return createBlendEffect(
        sources.second.colorTexture,
        s.progress,
        s.opacity,
      );
    case "CopyShader":
      return createCopyEffect(s.opacity);
    case "KaleidoShader":
      return createKaleidoscopeEffect(s.sides, s.angle);
    case "LuminosityHighPassShader":
      return createLuminosityHighPassEffect(s.threshold, s.width, s.fallback);
    case "MirrorShader":
      return createMirrorEffect(MIRROR_SIDES[s.side]);
    case "RGBShiftShader":
      return createRgbShiftEffect(s.amount, s.angle);
    case "SepiaShader":
      return createSepiaEffect(s.amount);
    case "UnpackDepthRGBAShader":
      return createDepthVisualizationEffect({ opacity: s.opacity });
    case "VignetteShader":
      return createVignetteEffect(s.offset, s.darkness);
    default:
      throw new Error("Unknown screen-space module " + row.module);
  }
}

async function probe(gpu) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const camera = new OrthographicCamera();
  const scene = new Scene();
  const view = createFullscreenViewport(camera);

  const options = {
    width: WIDTH,
    height: HEIGHT,
    format: "rgba16float",
    depth: false,
  };
  /** Paints one exact image into a fresh target, one full-screen clear per texel. */
  const paint = (image) => {
    const surface = new RenderTarget(options);
    native.render(
      scene,
      image.map((clearColor, i) => ({
        ...view,
        id: "texel-" + String(i),
        x: (i % WIDTH) / WIDTH,
        y: Math.floor(i / WIDTH) / HEIGHT,
        width: 1 / WIDTH,
        height: 1 / HEIGHT,
        clearColor,
      })),
      undefined,
      surface,
    );
    return surface;
  };
  /** The palette image every module except the two special sources draws. */
  const palette = paint(SOURCE_IMAGE);
  /** The bright flat source whose luminance crosses the bleach pivot. */
  const flat = paint(BLEACH_IMAGE);
  /** The rotated second image the blend rows mix toward. */
  const second = paint(SECOND_IMAGE);
  const destination = new RenderTarget(options);

  const rows = [];
  for (const row of REST_A_ROWS) {
    const key = rowSource(row);
    const sources = { palette, flat, second };

    native.render(
      scene,
      [{ ...view, clearColor: CLEAR }],
      undefined,
      destination,
    );

    native.renderEffect({
      kind: "effect",
      source: sources[key].colorTexture,
      target: destination,
      effect: nativeEffect(row, sources),
    });

    const actual = Array.from(
      new Float32Array(await native.readPixels(destination)),
    );
    // One texel per entry of TEXELS.
    const expected = r187(row.id);
    rows.push({
      id: row.id,
      module: row.module,
      uniform: row.uniform,
      values: row.values,
      settings: row.settings,
      texels: TEXELS.map(([name, bx, by], i) => {
        const offset = 4 * (by * WIDTH + bx);
        return {
          name,
          bx,
          by,
          actual: actual.slice(offset, offset + 4),
          reference: expected[i],
        };
      }),
    });
  }

  palette.dispose();
  flat.dispose();
  second.dispose();
  destination.dispose();
  native.dispose();
  return rows;
}

window.addonRestAProbe = probe;
document.body.dataset.addonRestA = "ready";
