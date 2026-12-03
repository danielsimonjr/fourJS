import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { ConvolutionShader } from "three/addons/shaders/ConvolutionShader.js";
import { HorizontalBlurShader } from "three/addons/shaders/HorizontalBlurShader.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { VerticalBlurShader } from "three/addons/shaders/VerticalBlurShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import {
  createConvolutionEffect,
  createDirectionalBlurEffect,
  createTiltShiftEffect,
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
  columnFlatImage,
  KERNEL_DELTA,
  KERNEL_RAMP,
  rowFlatImage,
  sourceImage,
  TEXELS,
  WIDTH,
  HEIGHT,
} from "./addon-blur-expected.mjs";

/**
 * The five r187 blur-family shader modules, each drawn by fourJS and by r187
 * over the same source image, at two values of every non-texture uniform.
 *
 * ## Geometry of a row
 *
 * Both sources are 8 x 4 `rgba16float` surfaces holding the exactly
 * representable image `addon-blur-expected.mjs` describes; the setup is the
 * film family's (`addon-film-page.mjs`), re-used here. fourJS paints its own
 * by clearing one full-screen viewport per texel, so the shader reads the
 * intended value with no upload rounding; r187 samples the identical image out
 * of a half-float `DataTexture` attached to its read target. Both destinations
 * are cleared to {@link CLEAR} before every row draws, so "this row is off the
 * clear colour" is an assertion about a drawn frame rather than about an empty
 * framebuffer.
 *
 * ## Uniform values: dyadic, plus one non-dyadic probe
 *
 * `h`/`v` are mostly 1/8 and 1/4 (whole- and two-texel taps on the 8-wide
 * axis, and 1/2 and 1 texel on the 4-tall one), `r` is 0.25, 0.375, 0.5 and
 * 0.75, and `uImageIncrement` is ±1/8 or 1/16 on one axis. Every tap
 * coordinate `uv ± k * h` is therefore exactly representable in float32, so
 * neither engine drifts off a known sample position and the CPU oracle in
 * `addon-blur-expected.mjs` stays exact.
 *
 * On the horizontal axis, 1/8 and 1/4 are whole texel steps, so those taps land
 * on exact centres where a bilinear and a nearest sampler agree: they cannot
 * see a filtering defect. `vblur-v-eighth` can, because 1/8 of the four-row
 * image is half a texel. The `0.2` rows are the deliberate filter-sensitive
 * pair on *both* axes — 0.2 of a texel falls between centres everywhere, and
 * the oracle samples bilinearly, so a nearest filter moves those rows by tens
 * of half-float units, far outside the row tolerance.
 *
 * ## Axis-only rows
 *
 * Two structural rows prove the axis claims directly instead of only through
 * the oracle: `HorizontalBlurShader` over the row-flat image (constant along
 * x) must return that image unchanged at both `h` values — any vertical
 * leakage would mix rows that differ — and `VerticalBlurShader` over the
 * column-flat image (constant along y) must do the same against horizontal
 * leakage.
 */

const SOURCE_IMAGE = sourceImage();
const ROW_FLAT_IMAGE = rowFlatImage();
const COLUMN_FLAT_IMAGE = columnFlatImage();

/** A half-float texture for `texels`, in the row-major layout `DataTexture` uses. */
function imageTexture(texels, width = WIDTH, height = HEIGHT) {
  const texture = new THREE.DataTexture(
    Uint16Array.from(texels.flat(), (value) =>
      THREE.DataUtils.toHalfFloat(value),
    ),
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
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
  const rowFlat = paint(ROW_FLAT_IMAGE);
  const columnFlat = paint(COLUMN_FLAT_IMAGE);
  const destination = new RenderTarget(options);

  const halfFloatTarget = () =>
    new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  const writeTarget = halfFloatTarget();
  /** The r187 read target that carries `texture` as its `tDiffuse`. */
  const readTarget = (texture) => {
    const surface = halfFloatTarget();
    surface.texture.dispose();
    surface.texture = texture;
    return surface;
  };
  const sourceTexture = imageTexture(SOURCE_IMAGE);
  const rowFlatTexture = imageTexture(ROW_FLAT_IMAGE);
  const columnFlatTexture = imageTexture(COLUMN_FLAT_IMAGE);
  const sourceRead = readTarget(sourceTexture);
  const rowFlatRead = readTarget(rowFlatTexture);
  const columnFlatRead = readTarget(columnFlatTexture);

  const rows = [];
  /**
   * Clears both destinations to {@link CLEAR}, runs `draw`, and records the
   * sampled texels from both engines.
   */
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
    rows.push({
      id,
      module,
      uniform,
      values,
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

  // --- HorizontalBlurShader / VerticalBlurShader: tDiffuse, h / v --------
  /**
   * One directional-blur row. `image`/`read` swap the sampled surface for the
   * axis-only structural rows; `null` keeps the base image.
   */
  const blurRow = (id, module, uniform, values, axis, step, flat = null) => {
    const pass = new ShaderPass(
      module === "HorizontalBlurShader"
        ? HorizontalBlurShader
        : VerticalBlurShader,
    );
    pass.uniforms[uniform].value = step;
    return capture(id, module, uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: (flat?.surface ?? source).colorTexture,
        target: destination,
        effect: createDirectionalBlurEffect(axis, step),
      });
      pass.render(reference, writeTarget, flat?.read ?? sourceRead, 0, false);
    }).finally(() => {
      pass.dispose();
    });
  };
  await blurRow(
    "hblur-h-eighth",
    "HorizontalBlurShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 8,
  );
  await blurRow(
    "hblur-h-quarter",
    "HorizontalBlurShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 4,
  );
  // The row-flat image is constant along x, so a horizontal-only blur returns
  // it unchanged at both step values; vertical leakage would mix rows.
  await blurRow(
    "hblur-rowflat-eighth",
    "HorizontalBlurShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 8,
    { surface: rowFlat, read: rowFlatRead },
  );
  await blurRow(
    "hblur-rowflat-quarter",
    "HorizontalBlurShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 4,
    { surface: rowFlat, read: rowFlatRead },
  );
  await blurRow(
    "vblur-v-eighth",
    "VerticalBlurShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 8,
  );
  await blurRow(
    "vblur-v-quarter",
    "VerticalBlurShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 4,
  );
  // The one non-dyadic step in this fixture: 0.2 lands every tap between two
  // texel centres, so the row depends on the sampler *interpolating* rather
  // than snapping to the nearest texel. On the horizontal axis the dyadic steps
  // (1/8, 1/4 of an 8-wide source) are whole texels, where a nearest filter
  // would return the same pixels and a filtering defect would be invisible;
  // 0.2 of a texel is not, so a nearest filter moves these pixels by tens of
  // half-float units, far outside the row tolerance. (Vertically only `v` = 1/8
  // is sub-texel, so this row is what gives the horizontal axis the same
  // coverage and the vertical axis a value whose half-texel offset differs from
  // the existing one.)
  await blurRow(
    "hblur-h-nondyadic",
    "HorizontalBlurShader",
    "h",
    [1 / 8, 0.2],
    "horizontal",
    0.2,
  );
  await blurRow(
    "vblur-v-nondyadic",
    "VerticalBlurShader",
    "v",
    [1 / 8, 0.2],
    "vertical",
    0.2,
  );
  // The column-flat image is constant along y, so a vertical-only blur returns
  // it unchanged at both step values; horizontal leakage would mix columns.
  await blurRow(
    "vblur-columnflat-eighth",
    "VerticalBlurShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 8,
    { surface: columnFlat, read: columnFlatRead },
  );
  await blurRow(
    "vblur-columnflat-quarter",
    "VerticalBlurShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 4,
    { surface: columnFlat, read: columnFlatRead },
  );

  // --- HorizontalTiltShiftShader / VerticalTiltShiftShader: h/v, r -------
  /** One tilt-shift row: `axis` names the shader and the tap axis. */
  const tiltRow = (id, module, uniform, values, axis, step, r) => {
    const pass = new ShaderPass(
      axis === "horizontal"
        ? HorizontalTiltShiftShader
        : VerticalTiltShiftShader,
    );
    pass.uniforms[axis === "horizontal" ? "h" : "v"].value = step;
    pass.uniforms.r.value = r;
    return capture(id, module, uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: createTiltShiftEffect(axis, step, r),
      });
      pass.render(reference, writeTarget, sourceRead, 0, false);
    }).finally(() => {
      pass.dispose();
    });
  };
  // `r` moves the focus band: the spacing `h * abs(r - uv.y)` rewrites which
  // sampled rows are sharp, so both values must change the picture.
  await tiltRow(
    "tilth-r-quarter",
    "HorizontalTiltShiftShader",
    "r",
    [0.25, 0.75],
    "horizontal",
    1 / 8,
    0.25,
  );
  await tiltRow(
    "tilth-r-threequarters",
    "HorizontalTiltShiftShader",
    "r",
    [0.25, 0.75],
    "horizontal",
    1 / 8,
    0.75,
  );
  // `h` sets the blur amount away from the focus band.
  await tiltRow(
    "tilth-h-eighth",
    "HorizontalTiltShiftShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 8,
    0.5,
  );
  await tiltRow(
    "tilth-h-quarter",
    "HorizontalTiltShiftShader",
    "h",
    [1 / 8, 1 / 4],
    "horizontal",
    1 / 4,
    0.5,
  );
  await tiltRow(
    "tiltv-r-quarter",
    "VerticalTiltShiftShader",
    "r",
    [0.25, 0.75],
    "vertical",
    1 / 8,
    0.25,
  );
  await tiltRow(
    "tiltv-r-threequarters",
    "VerticalTiltShiftShader",
    "r",
    [0.25, 0.75],
    "vertical",
    1 / 8,
    0.75,
  );
  await tiltRow(
    "tiltv-v-eighth",
    "VerticalTiltShiftShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 8,
    0.5,
  );
  await tiltRow(
    "tiltv-v-quarter",
    "VerticalTiltShiftShader",
    "v",
    [1 / 8, 1 / 4],
    "vertical",
    1 / 4,
    0.5,
  );
  // The focus band at a row's exact centre: `r` is set to the `uv.y` of the
  // sampled row, so `abs(r - uv.y)` is exactly 0 there and the nine taps
  // collapse onto the centre texel — the row must reproduce its source exactly
  // on both engines, while the other sampled rows stay blurred. This is the
  // only row where the *minimum* of the falloff is asserted; every other tilt
  // row only says the falloff changes something, which a falloff with the wrong
  // offset or a floor (a spacing clamped away from zero) would still satisfy.
  await tiltRow(
    "tilth-focus-exact",
    "HorizontalTiltShiftShader",
    "r",
    [0.375, 0.5],
    "horizontal",
    1 / 8,
    0.375,
  );
  await tiltRow(
    "tiltv-focus-exact",
    "VerticalTiltShiftShader",
    "r",
    [0.375, 0.5],
    "vertical",
    1 / 8,
    0.375,
  );

  // --- ConvolutionShader: tDiffuse, cKernel, uImageIncrement ------------
  /** One convolution row over the 25-tap r187 kernel array and UV increment. */
  const convRow = (id, uniform, values, kernel, increment) => {
    const pass = new ShaderPass(ConvolutionShader);
    pass.uniforms.cKernel.value = [...kernel];
    pass.uniforms.uImageIncrement.value.set(increment[0], increment[1]);
    return capture(id, "ConvolutionShader", uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: createConvolutionEffect(kernel, increment),
      });
      pass.render(reference, writeTarget, sourceRead, 0, false);
    }).finally(() => {
      pass.dispose();
    });
  };
  // Kernel A is the descending ramp; kernel B puts all weight on tap 6, so
  // its output is one texel at `uv - 6 * uImageIncrement`. The pair proves
  // the kernel contents, not just its length, reach the shader.
  await convRow(
    "conv-kernel-ramp",
    "cKernel",
    ["KERNEL_RAMP", "KERNEL_DELTA"],
    KERNEL_RAMP,
    [1 / 8, 0],
  );
  await convRow(
    "conv-kernel-delta",
    "cKernel",
    ["KERNEL_RAMP", "KERNEL_DELTA"],
    KERNEL_DELTA,
    [1 / 8, 0],
  );
  // The same ramp kernel at three increments: the sign flips the weighted
  // centroid (the kernel is asymmetric) and the axis moves the taps off x.
  await convRow(
    "conv-increment-left",
    "uImageIncrement",
    [
      [1 / 8, 0],
      [-1 / 8, 0],
      [0, 1 / 8],
    ],
    KERNEL_RAMP,
    [-1 / 8, 0],
  );
  await convRow(
    "conv-increment-up",
    "uImageIncrement",
    [
      [1 / 8, 0],
      [-1 / 8, 0],
      [0, 1 / 8],
    ],
    KERNEL_RAMP,
    [0, 1 / 8],
  );
  // A delta kernel at half-texel steps: the single non-zero tap must land on a
  // *different* source column at each sampled texel. At 1/8 the six-tap shift
  // pushes every one of the four sampled texels past column 0, so that row's
  // "is the shifted texel" assertion was satisfied by the clamp and could not
  // tell a wrong shift from a clamped one. At 1/16 the four samples land on
  // columns 0, 0, 3 and 2, so the assertion pins an interior texel — the only
  // place a sign or half-width error in the centring is observable.
  await convRow(
    "conv-delta-halfstep",
    "uImageIncrement",
    [
      [1 / 8, 0],
      [1 / 16, 0],
    ],
    KERNEL_DELTA,
    [1 / 16, 0],
  );

  source.dispose();
  rowFlat.dispose();
  columnFlat.dispose();
  destination.dispose();
  sourceTexture.dispose();
  rowFlatTexture.dispose();
  columnFlatTexture.dispose();
  sourceRead.dispose();
  rowFlatRead.dispose();
  columnFlatRead.dispose();
  writeTarget.dispose();
  native.dispose();
  reference.dispose();
  return rows;
}

window.addonBlurProbe = probe;
document.body.dataset.addonBlur = "ready";
