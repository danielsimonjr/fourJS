import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BlendShader } from "three/addons/shaders/BlendShader.js";
import { BleachBypassShader } from "three/addons/shaders/BleachBypassShader.js";
import { CopyShader } from "three/addons/shaders/CopyShader.js";
import { KaleidoShader } from "three/addons/shaders/KaleidoShader.js";
import { LuminosityHighPassShader } from "three/addons/shaders/LuminosityHighPassShader.js";
import { MirrorShader } from "three/addons/shaders/MirrorShader.js";
import { RGBShiftShader } from "three/addons/shaders/RGBShiftShader.js";
import { SepiaShader } from "three/addons/shaders/SepiaShader.js";
import { UnpackDepthRGBAShader } from "three/addons/shaders/UnpackDepthRGBAShader.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";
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

/**
 * The ten r187 screen-space add-on modules of #1409d-a, each drawn by fourJS
 * and by r187 over the same source image, at two values of every non-texture
 * uniform.
 *
 * ## Geometry of a row
 *
 * The default source is the 8 x 4 `rgba16float` palette image the film family
 * introduced; fourJS paints it by clearing one full-screen viewport per texel,
 * and r187 samples the identical image out of a half-float `DataTexture`. The
 * `BleachBypassShader` rows draw a second, brighter flat source whose
 * luminance crosses the shader's `0.45` pivot — the palette image never
 * reaches it — and the `BlendShader` rows add the palette's channel-rotated
 * twin as the shader's second input. Neither side uploads a normalised
 * 8-bit image, and neither reads back through an RGBA8 target.
 *
 * Both destinations are cleared to {@link CLEAR} before every row draws, so
 * "this row is off the clear colour" is an assertion about a drawn frame
 * rather than about an empty framebuffer.
 *
 * ## One row schedule
 *
 * {@link REST_A_ROWS} is imported from the oracle file, so the uniforms this
 * page draws and the uniforms the CPU predicts cannot drift apart. Each row
 * names the fourJS factory call and the r187 `ShaderPass` uniform writes that
 * implement it; the two are written side by side in {@link nativeEffect} and
 * {@link applyUniforms}.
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

/** The r187 shader definition each row's module draws through `ShaderPass`. */
const DEFINITIONS = {
  BleachBypassShader,
  BlendShader,
  CopyShader,
  KaleidoShader,
  LuminosityHighPassShader,
  MirrorShader,
  RGBShiftShader,
  SepiaShader,
  UnpackDepthRGBAShader,
  VignetteShader,
};

/** Writes `row.settings` into an r187 pass's uniform objects. */
function applyUniforms(pass, row) {
  const s = row.settings;
  switch (row.module) {
    case "BleachBypassShader":
      pass.uniforms.opacity.value = s.opacity;
      return;
    case "BlendShader":
      pass.uniforms.mixRatio.value = s.progress;
      pass.uniforms.opacity.value = s.opacity;
      return;
    case "CopyShader":
    case "UnpackDepthRGBAShader":
      pass.uniforms.opacity.value = s.opacity;
      return;
    case "KaleidoShader":
      pass.uniforms.sides.value = s.sides;
      pass.uniforms.angle.value = s.angle;
      return;
    case "LuminosityHighPassShader":
      pass.uniforms.luminosityThreshold.value = s.threshold;
      pass.uniforms.smoothWidth.value = s.width;
      // `setRGB` writes the working (linear-sRGB) space, so no transfer applies.
      pass.uniforms.defaultColor.value.setRGB(
        s.fallback[0],
        s.fallback[1],
        s.fallback[2],
      );
      pass.uniforms.defaultOpacity.value = s.fallback[3];
      return;
    case "MirrorShader":
      pass.uniforms.side.value = s.side;
      return;
    case "RGBShiftShader":
      pass.uniforms.amount.value = s.amount;
      pass.uniforms.angle.value = s.angle;
      return;
    case "SepiaShader":
      pass.uniforms.amount.value = s.amount;
      return;
    case "VignetteShader":
      pass.uniforms.offset.value = s.offset;
      pass.uniforms.darkness.value = s.darkness;
      return;
    default:
      throw new Error("Unknown screen-space module " + row.module);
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
  /** The palette image every module except the two special sources draws. */
  const palette = paint(SOURCE_IMAGE);
  /** The bright flat source whose luminance crosses the bleach pivot. */
  const flat = paint(BLEACH_IMAGE);
  /** The rotated second image the blend rows mix toward. */
  const second = paint(SECOND_IMAGE);
  const destination = new RenderTarget(options);

  const halfFloatTarget = () =>
    new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  const writeTarget = halfFloatTarget();
  const paletteTexture = imageTexture(SOURCE_IMAGE);
  const flatTexture = imageTexture(BLEACH_IMAGE);
  const secondTexture = imageTexture(SECOND_IMAGE);
  /**
   * The r187 read target that carries a row's source as its `tDiffuse`. Its
   * own size matters as well as the texture's: r187's `ShaderPass` writes
   * `tDiffuse` from `readBuffer.texture`, and a quad sized to a different
   * buffer would move `vUv` away from the texel centres these rows sample.
   * `BlendShader` instead names `tDiffuse1`, which stays bound to this target
   * while `tDiffuse2` carries the rotated image explicitly.
   */
  const readTarget = halfFloatTarget();
  readTarget.texture.dispose();
  readTarget.texture = paletteTexture;

  const rows = [];
  /**
   * One `ShaderPass` per module, built once. Each holds its own cloned uniforms,
   * so a row writes only its module's settings and the shader program is
   * compiled once rather than per row.
   */
  const passes = new Map();
  try {
    for (const row of REST_A_ROWS) {
      let pass = passes.get(row.module);
      if (pass === undefined) {
        pass = new ShaderPass(
          DEFINITIONS[row.module],
          row.module === "BlendShader" ? "tDiffuse1" : "tDiffuse",
        );
        if (row.module === "BlendShader")
          pass.uniforms.tDiffuse2.value = secondTexture;
        passes.set(row.module, pass);
      }
      applyUniforms(pass, row);
      const key = rowSource(row);
      const sources = { palette, flat, second };
      readTarget.texture = key === "flat" ? flatTexture : paletteTexture;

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
        source: sources[key].colorTexture,
        target: destination,
        effect: nativeEffect(row, sources),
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

  palette.dispose();
  flat.dispose();
  second.dispose();
  destination.dispose();
  paletteTexture.dispose();
  flatTexture.dispose();
  secondTexture.dispose();
  readTarget.dispose();
  writeTarget.dispose();
  native.dispose();
  reference.dispose();
  return rows;
}

window.addonRestAProbe = probe;
document.body.dataset.addonRestA = "ready";
