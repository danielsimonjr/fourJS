import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ACESFilmicToneMappingShader } from "three/addons/shaders/ACESFilmicToneMappingShader.js";
import { FocusShader } from "three/addons/shaders/FocusShader.js";
import { FreiChenShader } from "three/addons/shaders/FreiChenShader.js";
import { NormalMapShader } from "three/addons/shaders/NormalMapShader.js";
import { SobelOperatorShader } from "three/addons/shaders/SobelOperatorShader.js";
import { TriangleBlurShader } from "three/addons/shaders/TriangleBlurShader.js";
import {
  createFocusEffect,
  createHeightNormalEffect,
  createImageEdgeEffect,
  createTriangleBlurEffect,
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
  REST_B_ROWS,
  TEXELS,
  WIDTH,
  sourceImage,
} from "./addon-rest-b-expected.mjs";

/**
 * The twenty-four remaining r187 shader add-ons of #1409d-b. Seven of them are
 * screen-space filters this fixture draws per uniform on both engines; the
 * other seventeen consume scene inputs (depth, normals, noise, cubemaps, a
 * lit material or a 3D volume) that the screen-effect pipeline here does not
 * build, and are enumerated in `addon-rest-b-expected.mjs` with the merged
 * fixture that exercises each. This page never marks those seventeen done.
 *
 * ## Geometry of a row
 *
 * The source is the 8 x 4 `rgba16float` palette image the film family
 * introduced; fourJS paints it by clearing one full-screen viewport per texel,
 * and r187 samples the identical image out of a half-float `DataTexture`.
 * Neither side uploads a normalised 8-bit image, and neither reads back through
 * an RGBA8 target.
 *
 * Both destinations are cleared to {@link CLEAR} before every row draws, so
 * "this row is off the clear colour" is an assertion about a drawn frame
 * rather than about an empty framebuffer.
 *
 * ## One row schedule
 *
 * {@link REST_B_ROWS} is imported from the oracle file, so the uniforms this
 * page draws and the uniforms the CPU predicts cannot drift apart. Each row
 * names the fourJS call and the r187 pass uniform writes that implement it, in
 * {@link nativeEffect} and {@link applyUniforms}. Rows whose module draws
 * through a plain `ShaderPass` share one pass instance per module, so a program
 * is compiled once rather than per row.
 *
 * ## Random samples
 *
 * `TriangleBlurShader` uses r187's `rand()` hash on both engines; fourJS folds
 * the sine argument with `mod(pi)` like `ShaderChunk/common.glsl.js`. A CPU
 * oracle cannot reproduce the GPU sine, so the check fits each engine's tap
 * offset from its pixel and pins the twenty-one-tap kernel from that offset.
 * Nothing here calls `Date.now()` or reads a wall clock.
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

/** The fourJS screen effect each row's module and settings produce. */
function nativeEffect(row) {
  const s = row.settings;
  switch (row.module) {
    case "FocusShader":
      return createFocusEffect(s.width, s.height, s.distance, s.wave);
    case "FreiChenShader":
      return createImageEdgeEffect("frei-chen", s.width, s.height);
    case "SobelOperatorShader":
      return createImageEdgeEffect("sobel", s.width, s.height);
    case "NormalMapShader":
      return createHeightNormalEffect(s.width, s.height, s.normalZ);
    case "TriangleBlurShader":
      return createTriangleBlurEffect(s.delta);
    default:
      throw new Error("No screen effect for " + row.module);
  }
}

/** The r187 shader definition each non-output row draws through `ShaderPass`. */
const DEFINITIONS = {
  FocusShader,
  FreiChenShader,
  SobelOperatorShader,
  NormalMapShader,
  TriangleBlurShader,
};

/**
 * The pass's sampler name for a module. `NormalMapShader` names its input
 * `heightMap`; the rest take `tDiffuse`. `TriangleBlurShader` names `texture`,
 * which shadows GLSL ES 3's built-in, so the page renames it to `sourceMap`.
 */
function passSampler(module) {
  if (module === "NormalMapShader") return "heightMap";
  if (module === "TriangleBlurShader") return "sourceMap";
  return "tDiffuse";
}

/** The r187 shader definition, with the small source rewrites r187 needs to compile. */
function definition(module) {
  if (module === "TriangleBlurShader")
    return {
      ...TriangleBlurShader,
      uniforms: {
        sourceMap: TriangleBlurShader.uniforms.texture,
        delta: TriangleBlurShader.uniforms.delta,
      },
      fragmentShader: TriangleBlurShader.fragmentShader.replace(
        /\btexture\b/g,
        "sourceMap",
      ),
    };
  if (module === "FreiChenShader")
    // r187's Frei-Chen source uses a reserved GLSL ES 3 identifier (`sample`)
    // and declares `texel` from a uniform in a global initializer, which the
    // WebGL2 compiler rejects. The merged dot-film page makes the same two
    // rewrites; the nine convolutions are untouched.
    return {
      ...FreiChenShader,
      fragmentShader: FreiChenShader.fragmentShader
        .replace(/\bsample\b/g, "sampleColor")
        .replace(
          /(vec2 texel = [^;]+;)([\s\S]*?void main\(void\)\s*\{)/,
          "$2\n$1",
        ),
    };
  return DEFINITIONS[module];
}

/** Writes `row.settings` into an r187 pass's uniform objects. */ function applyUniforms(
  pass,
  row,
) {
  const s = row.settings;
  switch (row.module) {
    case "FocusShader":
      pass.uniforms.screenWidth.value = s.width;
      pass.uniforms.screenHeight.value = s.height;
      pass.uniforms.sampleDistance.value = s.distance;
      pass.uniforms.waveFactor.value = s.wave;
      return;
    case "FreiChenShader":
      pass.uniforms.aspect.value.set(s.width, s.height);
      return;
    case "SobelOperatorShader":
      pass.uniforms.resolution.value.set(s.width, s.height);
      return;
    case "NormalMapShader":
      pass.uniforms.resolution.value.set(s.width, s.height);
      pass.uniforms.height.value = s.normalZ;
      return;
    case "TriangleBlurShader":
      pass.uniforms.delta.value.set(s.delta[0], s.delta[1]);
      return;
    default:
      throw new Error("No uniforms for " + row.module);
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
  const palette = paint(SOURCE_IMAGE);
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
  const readTarget = halfFloatTarget();
  readTarget.texture.dispose();
  readTarget.texture = paletteTexture;

  const rows = [];
  /** Clears both destinations, runs `draw`, and records the sampled texels. */
  async function capture(id, module, uniform, values, draw) {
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
    draw();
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
    const schedule = REST_B_ROWS.find((row) => row.id === id);
    rows.push({
      id,
      module,
      uniform,
      values,
      settings: schedule?.settings,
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

  const passes = new Map();
  try {
    for (const row of REST_B_ROWS) {
      if (row.module === "ACESFilmicToneMappingShader") {
        // r187's own shader pass, over the same half-float source, with an
        // sRGB-tagged destination like fourJS's present pass.
        const pass = new ShaderPass(ACESFilmicToneMappingShader);
        const srgb = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
          type: THREE.HalfFloatType,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
          depthBuffer: false,
          colorSpace: THREE.SRGBColorSpace,
        });
        srgb.texture.dispose();
        srgb.texture = paletteTexture;
        try {
          pass.uniforms.exposure.value = row.settings.exposure;
          await capture(row.id, row.module, row.uniform, row.values, () => {
            native.renderEffect({
              kind: "effect",
              source: palette.colorTexture,
              target: destination,
              effect: {
                kind: "output-transform",
                toneMapping: "aces-filmic",
                exposure: row.settings.exposure,
              },
            });
            pass.render(reference, writeTarget, srgb, 0, false);
          });
        } finally {
          pass.dispose();
          srgb.dispose();
        }
        continue;
      }
      if (row.module === "OutputShader") {
        // `OutputPass.render` rewrites `toneMappingExposure` from the renderer
        // and rebuilds its defines from the renderer's tone mapping and output
        // colour space, so the reference renderer is configured rather than
        // the pass's uniforms.
        reference.toneMapping = THREE.LinearToneMapping;
        reference.toneMappingExposure = row.settings.exposure;
        reference.outputColorSpace = THREE.SRGBColorSpace;
        const pass = new OutputPass();
        try {
          await capture(row.id, row.module, row.uniform, row.values, () => {
            native.renderEffect({
              kind: "effect",
              source: palette.colorTexture,
              target: destination,
              effect: {
                kind: "output-transform",
                toneMapping: "linear",
                exposure: row.settings.exposure,
              },
            });
            pass.render(reference, writeTarget, readTarget, 0, false);
          });
        } finally {
          pass.dispose();
          reference.toneMapping = THREE.NoToneMapping;
          reference.toneMappingExposure = 1;
        }
        continue;
      }
      let pass = passes.get(row.module);
      if (pass === undefined) {
        pass = new ShaderPass(definition(row.module), passSampler(row.module));
        passes.set(row.module, pass);
      }
      applyUniforms(pass, row);
      await capture(row.id, row.module, row.uniform, row.values, () => {
        native.renderEffect({
          kind: "effect",
          source: palette.colorTexture,
          target: destination,
          effect: nativeEffect(row),
        });
        pass.render(reference, writeTarget, readTarget, 0, false);
      });
    }
  } finally {
    for (const pass of passes.values()) pass.dispose();
  }

  palette.dispose();
  destination.dispose();
  paletteTexture.dispose();
  readTarget.dispose();
  writeTarget.dispose();
  native.dispose();
  reference.dispose();
  return rows;
}

window.addonRestBProbe = probe;
document.body.dataset.addonRestB = "ready";
