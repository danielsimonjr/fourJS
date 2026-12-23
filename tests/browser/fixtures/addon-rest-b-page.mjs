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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-rest-b-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The twenty-four remaining r187 shader add-ons of #1409d-b. Seven of them are
 * screen-space filters this fixture compares per uniform with r187; the
 * other seventeen consume scene inputs (depth, normals, noise, cubemaps, a
 * lit material or a 3D volume) that the screen-effect pipeline here does not
 * build, and are enumerated in `addon-rest-b-expected.mjs` with the merged
 * fixture that exercises each. This page never marks those seventeen done.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-rest-b-page.json` holds what three 0.187.0
 * drew with the setup described below.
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

async function probe(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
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
  const palette = paint(SOURCE_IMAGE);
  const destination = new RenderTarget(options);

  const rows = [];
  /** Clears the destination, runs `draw`, and pairs the sampled texels with r187's. */
  async function capture(id, module, uniform, values, draw) {
    native.render(
      scene,
      [{ ...view, clearColor: CLEAR }],
      undefined,
      destination,
    );
    draw();
    const actual = Array.from(
      new Float32Array(await native.readPixels(destination)),
    );
    const expected = r187(id);
    const schedule = REST_B_ROWS.find((row) => row.id === id);
    rows.push({
      id,
      module,
      uniform,
      values,
      settings: schedule?.settings,
      texels: TEXELS.map(([name, bx, by], index) => {
        const offset = 4 * (by * WIDTH + bx);
        return {
          name,
          bx,
          by,
          actual: actual.slice(offset, offset + 4),
          reference: expected[index],
        };
      }),
    });
  }

  for (const row of REST_B_ROWS) {
    if (row.module === "ACESFilmicToneMappingShader") {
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
      });
      continue;
    }
    if (row.module === "OutputShader") {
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
      });
      continue;
    }
    await capture(row.id, row.module, row.uniform, row.values, () => {
      native.renderEffect({
        kind: "effect",
        source: palette.colorTexture,
        target: destination,
        effect: nativeEffect(row),
      });
    });
  }

  palette.dispose();
  destination.dispose();
  native.dispose();
  return rows;
}

window.addonRestBProbe = probe;
document.body.dataset.addonRestB = "ready";
