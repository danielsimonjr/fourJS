import {
  AfterimagePass,
  DotScreenPass,
  FilmPass,
  GlitchPass,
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
  DISPLACEMENT,
  GLITCH,
  HEIGHT,
  latestImage,
  previousImage,
  sourceImage,
  FLAT,
  TEXELS,
  WIDTH,
} from "./addon-film-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-film-page.json" with { type: "json" };

/**
 * The four r187 film-family shader modules, each drawn by fourJS and compared
 * with the texels that r187 drew over the same source image, at two values of
 * every non-texture uniform.
 *
 * ## Geometry of a row
 *
 * Every source is an 8 x 4 `rgba16float` surface holding the exactly
 * representable image `addon-film-expected.mjs` describes. The page paints
 * it by clearing one full-screen viewport per texel, so the shader reads the
 * intended value with no upload rounding. r187 sampled the identical image out
 * of a half-float `DataTexture` when it was recorded. Neither side
 * uploaded a normalised 8-bit image or read back through an RGBA8
 * target, so a negative or over-bright result is the result rather than a
 * clamp.
 *
 * The destination is cleared to {@link CLEAR} before every row draws, so
 * "this row is off the clear colour" and "these two rows differ" are
 * assertions about a drawn frame rather than about an empty framebuffer.
 *
 * ## Determinism
 *
 * Nothing here reads the clock. `FilmShader`'s `time`, `DigitalGlitch`'s
 * `seed`, and the glitch displacement map all come from the row or from the
 * seeded table the oracle file holds, so running a row twice produces the same
 * grain - the `film-time-repeat` row exists to assert exactly that.
 */

const SOURCE_IMAGE = sourceImage();
const PREVIOUS_IMAGE = previousImage();
const LATEST_IMAGE = latestImage();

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
  const source = paint(SOURCE_IMAGE);
  const previous = paint(PREVIOUS_IMAGE);
  const latest = paint(LATEST_IMAGE);
  const destination = new RenderTarget(options);

  const rows = [];
  /**
   * Clears the destination to {@link CLEAR}, runs `draw`, and returns the
   * sampled texels next to the recorded r187 ones.
   */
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
    // One texel per entry of TEXELS.
    const expected = r187(id);
    rows.push({
      id,
      module,
      uniform,
      values,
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

  // --- FilmShader: tDiffuse, time, intensity, grayscale -----------------
  const filmRow = (id, uniform, values, intensity, grayscale, time) => {
    return capture(id, "FilmShader", uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: new FilmPass(intensity, grayscale).effect(time),
      });
    });
  };
  await filmRow(
    "film-intensity-zero",
    "intensity",
    [0, 0.5, 1],
    0,
    false,
    0.25,
  );
  await filmRow(
    "film-intensity-half",
    "intensity",
    [0, 0.5, 1],
    0.5,
    false,
    0.25,
  );
  await filmRow(
    "film-intensity-full",
    "intensity",
    [0, 0.5, 1],
    1,
    false,
    0.25,
  );
  await filmRow(
    "film-grayscale-off",
    "grayscale",
    [false, true],
    1,
    false,
    0.25,
  );
  await filmRow("film-grayscale-on", "grayscale", [false, true], 1, true, 0.25);
  await filmRow("film-time-a", "time", [0.25, 0.5], 1, false, 0.25);
  await filmRow("film-time-b", "time", [0.25, 0.5], 1, false, 0.5);
  // The same (time, intensity) a second time: the grain is a pure function of
  // both, so this row must equal `film-time-a` exactly. It does in the recording too.
  await filmRow("film-time-repeat", "time", [0.25, 0.5], 1, false, 0.25);

  // --- DotScreenShader: tDiffuse, tSize, center, angle, scale -----------
  /**
   * A uniform-colour source of `width` x `height`. Uniform is
   * the point: two rows over different sizes sample the same colour and the
   * same `uv`, so `tSize` is the only term that can move between them.
   */
  const flatSource = (width, height) => {
    const image = Array.from({ length: width * height }, () => FLAT);
    const surface = new RenderTarget({ ...options, width, height });
    native.render(
      scene,
      image.map((clearColor, i) => ({
        ...view,
        id: "flat-" + String(i),
        x: (i % width) / width,
        y: Math.floor(i / width) / height,
        width: 1 / width,
        height: 1 / height,
        clearColor,
      })),
      undefined,
      surface,
    );
    return surface;
  };
  const flatSmall = flatSource(4, 2);
  const flatLarge = flatSource(8, 4);
  /** `size` selects which uniform source a row samples; null keeps the shaded one. */
  const dotsRow = (id, uniform, values, center, angle, scale, flat = null) => {
    return capture(id, "DotScreenShader", uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: (flat ?? source).colorTexture,
        target: destination,
        effect: new DotScreenPass(
          { x: center[0], y: center[1] },
          angle,
          scale,
        ).effect(flat?.width ?? WIDTH, flat?.height ?? HEIGHT),
      });
    });
  };
  // The pattern argument stays inside a few radians of zero so the CPU oracle
  // sees the same `sin` arguments: a large argument loses precision to the
  // argument itself, not to the function.
  await dotsRow(
    "dot-center-a",
    "center",
    [
      [0.5, 0.5],
      [3.5, 2.5],
    ],
    [0.5, 0.5],
    1.2,
    0.8,
  );
  await dotsRow(
    "dot-center-b",
    "center",
    [
      [0.5, 0.5],
      [3.5, 2.5],
    ],
    [3.5, 2.5],
    1.2,
    0.8,
  );
  await dotsRow("dot-angle-a", "angle", [0, 0.9], [2, 2], 0, 0.8);
  await dotsRow("dot-angle-b", "angle", [0, 0.9], [2, 2], 0.9, 0.8);
  await dotsRow("dot-scale-a", "scale", [0.6, 1.4], [2, 2], 1.1, 0.6);
  await dotsRow("dot-scale-b", "scale", [0.6, 1.4], [2, 2], 1.1, 1.4);
  // `tSize` is the source's texel size, so the pair swaps the source surface
  // rather than a uniform value: same colour, same uv, different `tSize`.
  await dotsRow(
    "dot-size-small",
    "tSize",
    [
      [4, 2],
      [8, 4],
    ],
    [2, 1.5],
    1.1,
    0.8,
    flatSmall,
  );
  await dotsRow(
    "dot-size-large",
    "tSize",
    [
      [4, 2],
      [8, 4],
    ],
    [2, 1.5],
    1.1,
    0.8,
    flatLarge,
  );

  // --- DigitalGlitch: byp, amount, angle, seed, seed_x/y, distortions, col_s
  const glitchRow = (id, uniform, values, overrides = {}, bypass = null) => {
    const settings = { ...GLITCH, ...overrides };
    let cursor = 0;
    const glitch = new GlitchPass(4, () => DISPLACEMENT[cursor++ % 16]);
    return capture(id, "DigitalGlitch", uniform, values, () => {
      // `byp >= 1` copies the source through untouched, which is the pass
      // fourJS's `GlitchPass` emits as `{ kind: "copy" }` on a resting frame.
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect:
          bypass === null
            ? glitch.effect(WIDTH, HEIGHT, settings)
            : { kind: "copy" },
      });
    }).finally(() => {
      glitch.dispose();
    });
  };
  await glitchRow("glitch-amount-zero", "amount", [0, 0.05], { amount: 0 });
  await glitchRow("glitch-amount-live", "amount", [0, 0.05]);
  await glitchRow("glitch-angle-zero", "angle", [0, 0.4], { angle: 0 });
  await glitchRow("glitch-angle-live", "angle", [0, 0.4]);
  // The seed also picks the displacement sample and the snow hash, so the pair
  // that isolates it runs at `amount = 0`, where the snow term is gone.
  await glitchRow("glitch-seed-low", "seed", [1, 2], { seed: 1, amount: 0 });
  await glitchRow("glitch-seed-high", "seed", [1, 2], { seed: 2, amount: 0 });
  await glitchRow("glitch-seedx-negative", "seed_x", [-0.6, 0.6], {
    seedX: -0.6,
  });
  await glitchRow("glitch-seedx-positive", "seed_x", [-0.6, 0.6], {
    seedX: 0.6,
  });
  await glitchRow("glitch-seedy-positive", "seed_y", [-0.6, 0.6], {
    seedY: 0.6,
  });
  await glitchRow("glitch-seedy-negative", "seed_y", [-0.6, 0.6], {
    seedY: -0.6,
  });
  await glitchRow("glitch-distortion-x-a", "distortion_x", [0.4, 0.7], {
    distortionX: 0.4,
  });
  await glitchRow("glitch-distortion-x-b", "distortion_x", [0.4, 0.7], {
    distortionX: 0.7,
  });
  await glitchRow("glitch-distortion-y-a", "distortion_y", [0.3, 0.6], {
    distortionY: 0.6,
  });
  await glitchRow("glitch-distortion-y-b", "distortion_y", [0.3, 0.6], {
    distortionY: 0.3,
  });
  await glitchRow("glitch-band-a", "col_s", [0.15, 0.3], { bandWidth: 0.15 });
  await glitchRow("glitch-band-b", "col_s", [0.15, 0.3], { bandWidth: 0.3 });
  await glitchRow("glitch-bypass-off", "byp", [0, 1]);
  await glitchRow("glitch-bypass-on", "byp", [0, 1], {}, 1);

  // --- AfterimageShader: damp, tOld, tNew -------------------------------
  /** One row: `history` is the older frame and `current` the newest one. */
  const afterimageRow = (
    id,
    uniform,
    values,
    damp,
    history = previous,
    current = latest,
  ) => {
    return capture(id, "AfterimageShader", uniform, values, () => {
      const composite = new AfterimagePass(damp);
      composite.render(native, history, destination);
      composite.render(native, current, destination);
      composite.dispose();
    });
  };
  await afterimageRow("afterimage-damp-half", "damp", [0.5, 0.9], 0.5);
  await afterimageRow("afterimage-damp-high", "damp", [0.5, 0.9], 0.9);
  await afterimageRow("afterimage-damp-zero", "damp", [0, 1], 0);
  await afterimageRow("afterimage-damp-one", "damp", [0, 1], 1);
  // `tNew` alone: `tOld` and `damp` are fixed, so the only thing that moves
  // between these two rows is which image is the newest frame.
  await afterimageRow(
    "afterimage-tnew-history",
    "tNew",
    [0, 1],
    0.75,
    previous,
    previous,
  );
  await afterimageRow(
    "afterimage-tnew-latest",
    "tNew",
    [0, 1],
    0.75,
    previous,
    latest,
  );
  // Swap the two sampler roles: `tOld` carries the newest frame and `tNew` the
  // history, so the damped term comes from the other image.
  await afterimageRow(
    "afterimage-textures-swapped",
    "tOld",
    [0, 1],
    0.75,
    latest,
    previous,
  );

  source.dispose();
  previous.dispose();
  latest.dispose();
  destination.dispose();
  flatSmall.dispose();
  flatLarge.dispose();
  native.dispose();
  return rows;
}

window.addonFilmProbe = probe;
document.body.dataset.addonFilm = "ready";
