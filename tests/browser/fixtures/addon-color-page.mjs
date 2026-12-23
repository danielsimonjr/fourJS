import {
  createBrightnessContrastEffect,
  createColorCorrectionEffect,
  createColorifyEffect,
  createExposureEffect,
  createHueSaturationEffect,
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
  COLOR_ROWS,
  HEIGHT,
  sourceImage,
  TEXELS,
  WIDTH,
} from "./addon-color-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-color-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The five r187 colour-family shader modules, each drawn by fourJS and by r187
 * over the same source image, at two or three values of every uniform.
 *
 * ## Geometry of a row
 *
 * The source is an 8 x 4 `rgba16float` surface holding exactly the image
 * `addon-color-expected.mjs` describes. fourJS paints its own by clearing one
 * full-screen viewport per texel, so the shader reads the intended value with
 * no upload rounding; r187 samples the identical image out of a half-float
 * `DataTexture` attached to its read target. Neither side uploads a normalised
 * 8-bit image, and neither reads back through an RGBA8 target, so a negative
 * result — `bc-contrast-higher` produces `-0.25` — is the result rather than a
 * clamp.
 *
 * Both destinations are cleared to {@link CLEAR} before every row draws, so
 * "this row is off the clear colour" is an assertion about a drawn frame
 * rather than about an empty framebuffer.
 *
 * ## One row schedule
 *
 * {@link COLOR_ROWS} is imported from the oracle file, so the uniforms this
 * page draws and the uniforms the CPU predicts cannot drift apart. Each row
 * names the fourJS factory call and the r187 `ShaderPass` uniform writes that
 * implement it; the two are written side by side in {@link drawRow}.
 */

const SOURCE_IMAGE = sourceImage();

/** The fourJS graph effect each row's module and settings produce. */
function nativeEffect(row) {
  switch (row.module) {
    case "BrightnessContrastShader":
      return createBrightnessContrastEffect(
        row.settings.brightness,
        row.settings.contrast,
      );
    case "HueSaturationShader":
      return createHueSaturationEffect(
        row.settings.hue,
        row.settings.saturation,
      );
    case "ColorCorrectionShader":
      return createColorCorrectionEffect(
        row.settings.power,
        row.settings.multiply,
        row.settings.add,
      );
    case "ColorifyShader":
      return createColorifyEffect(row.settings.color);
    case "ExposureShader":
      return createExposureEffect(row.settings.exposure);
    default:
      throw new Error("Unknown colour module " + row.module);
  }
}

async function probe(gpu) {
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
  const source = paint(SOURCE_IMAGE);
  const destination = new RenderTarget(options);

  const rows = [];
  const reference = recorded(gpu ? "webgpu" : "webgl");
  try {
    for (const row of COLOR_ROWS) {
      native.render(
        scene,
        [{ ...view, clearColor: CLEAR }],
        undefined,
        destination,
      );

      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: nativeEffect(row),
      });

      const actual = Array.from(
        new Float32Array(await native.readPixels(destination)),
      );
      const expected = reference[row.id];
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: row.settings,
        texels: TEXELS.map(([name, bx, by]) => {
          const offset = 4 * (by * WIDTH + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected.slice(offset, offset + 4),
          };
        }),
      });
    }
  } finally {
    source.dispose();
    destination.dispose();
    native.dispose();
  }
  return rows;
}

window.addonColorProbe = probe;
document.body.dataset.addonColor = "ready";
