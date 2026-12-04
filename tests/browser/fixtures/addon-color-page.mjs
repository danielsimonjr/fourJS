import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BrightnessContrastShader } from "three/addons/shaders/BrightnessContrastShader.js";
import { ColorCorrectionShader } from "three/addons/shaders/ColorCorrectionShader.js";
import { ColorifyShader } from "three/addons/shaders/ColorifyShader.js";
import { ExposureShader } from "three/addons/shaders/ExposureShader.js";
import { HueSaturationShader } from "three/addons/shaders/HueSaturationShader.js";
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

/** A half-float texture for `texels`, in the row-major layout `DataTexture` uses. */
function imageTexture(texels) {
  const texture = new THREE.DataTexture(
    Uint16Array.from(texels.flat(), (value) =>
      THREE.DataUtils.toHalfFloat(value),
    ),
    WIDTH,
    HEIGHT,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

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

/** The r187 shader definition each row's module draws through `ShaderPass`. */
const DEFINITIONS = {
  BrightnessContrastShader,
  HueSaturationShader,
  ColorCorrectionShader,
  ColorifyShader,
  ExposureShader,
};

/** Writes `row.settings` into an r187 pass's uniform objects. */
function applyUniforms(pass, row) {
  const s = row.settings;
  switch (row.module) {
    case "BrightnessContrastShader":
      pass.uniforms.brightness.value = s.brightness;
      pass.uniforms.contrast.value = s.contrast;
      return;
    case "HueSaturationShader":
      pass.uniforms.hue.value = s.hue;
      pass.uniforms.saturation.value = s.saturation;
      return;
    case "ColorCorrectionShader":
      pass.uniforms.powRGB.value.set(s.power[0], s.power[1], s.power[2]);
      pass.uniforms.mulRGB.value.set(
        s.multiply[0],
        s.multiply[1],
        s.multiply[2],
      );
      pass.uniforms.addRGB.value.set(s.add[0], s.add[1], s.add[2]);
      return;
    case "ColorifyShader":
      // `setRGB` writes the working (linear-sRGB) space, so no transfer applies.
      pass.uniforms.color.value.setRGB(s.color[0], s.color[1], s.color[2]);
      return;
    case "ExposureShader":
      pass.uniforms.exposure.value = s.exposure;
      return;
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
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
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

  const halfFloatTarget = () =>
    new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  const writeTarget = halfFloatTarget();
  const sourceTexture = imageTexture(SOURCE_IMAGE);
  /**
   * The r187 read target that carries `sourceTexture` as its `tDiffuse`. Its own
   * size matters as well as the texture's: r187's `ShaderPass` writes `tDiffuse`
   * from `readBuffer.texture`, and a quad sized to a different buffer would move
   * `vUv` away from the texel centres these rows sample.
   */
  const readTarget = halfFloatTarget();
  readTarget.texture.dispose();
  readTarget.texture = sourceTexture;

  const rows = [];
  /**
   * One `ShaderPass` per module, built once. Each holds its own cloned uniforms,
   * so a row writes only its module's settings and the shader program is
   * compiled once rather than per row.
   */
  const passes = new Map();
  try {
    for (const row of COLOR_ROWS) {
      let pass = passes.get(row.module);
      if (pass === undefined) {
        pass = new ShaderPass(DEFINITIONS[row.module]);
        passes.set(row.module, pass);
      }
      applyUniforms(pass, row);

      native.render(
        scene,
        [{ ...view, clearColor: CLEAR }],
        undefined,
        destination,
      );
      reference.setRenderTarget(writeTarget);
      reference.setClearColor(
        new THREE.Color(CLEAR[0], CLEAR[1], CLEAR[2]),
        CLEAR[3],
      );
      reference.clear();
      reference.setRenderTarget(null);

      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: nativeEffect(row),
      });
      pass.render(reference, writeTarget, readTarget, 0, false);

      const actual = Array.from(
        new Float32Array(await native.readPixels(destination)),
      );
      const words = new Uint16Array(WIDTH * HEIGHT * 4);
      await reference.readRenderTargetPixelsAsync(
        writeTarget,
        0,
        0,
        WIDTH,
        HEIGHT,
        words,
      );
      const expected = Array.from(words, (word) =>
        THREE.DataUtils.fromHalfFloat(word),
      );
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
    for (const pass of passes.values()) pass.dispose();
  }

  source.dispose();
  destination.dispose();
  sourceTexture.dispose();
  readTarget.dispose();
  writeTarget.dispose();
  native.dispose();
  reference.dispose();
  return rows;
}

window.addonColorProbe = probe;
document.body.dataset.addonColor = "ready";
