import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { DotScreenPass as ThreeDotScreenPass } from "three/addons/postprocessing/DotScreenPass.js";
import { AfterimageShader } from "three/addons/shaders/AfterimageShader.js";
import { DigitalGlitch } from "three/addons/shaders/DigitalGlitch.js";
import { FilmShader } from "three/addons/shaders/FilmShader.js";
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

/**
 * The four r187 film-family shader modules, each drawn by fourJS and by r187
 * over the same source image, at two values of every non-texture uniform.
 *
 * ## Geometry of a row
 *
 * Both sources are 8 x 4 `rgba16float` surfaces holding the exactly
 * representable image `addon-film-expected.mjs` describes. fourJS paints its
 * own by clearing one full-screen viewport per texel, so the shader reads the
 * intended value with no upload rounding; r187 samples the identical image out
 * of a half-float `DataTexture` attached to its read target. Neither side
 * uploads a normalised 8-bit image, and neither reads back through an RGBA8
 * target, so a negative or over-bright result is the result rather than a
 * clamp.
 *
 * Both destinations are cleared to {@link CLEAR} before every row draws, so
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
  const previous = paint(PREVIOUS_IMAGE);
  const latest = paint(LATEST_IMAGE);
  const destination = new RenderTarget(options);

  const halfFloatTarget = (width = WIDTH, height = HEIGHT) =>
    new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  const writeTarget = halfFloatTarget();
  /**
   * The r187 read target that carries `texture` as its `tDiffuse`. Its own
   * width and height matter as well as the texture's: r187's pass writes `tSize`
   * from `readBuffer.width/height`, so a target sized 8x4 would report 8x4
   * whatever texture it sampled.
   */
  const readTarget = (texture, width = WIDTH, height = HEIGHT) => {
    const surface = halfFloatTarget(width, height);
    surface.texture.dispose();
    surface.texture = texture;
    return surface;
  };
  const sourceTexture = imageTexture(SOURCE_IMAGE);
  const previousTexture = imageTexture(PREVIOUS_IMAGE);
  const latestTexture = imageTexture(LATEST_IMAGE);
  const sourceRead = readTarget(sourceTexture);
  const previousRead = readTarget(previousTexture);
  const latestRead = readTarget(latestTexture);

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

  // --- FilmShader: tDiffuse, time, intensity, grayscale -----------------
  const filmRow = (id, uniform, values, intensity, grayscale, time) => {
    const pass = new ShaderPass(FilmShader);
    pass.uniforms.intensity.value = intensity;
    pass.uniforms.grayscale.value = grayscale;
    pass.uniforms.time.value = time;
    return capture(id, "FilmShader", uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: destination,
        effect: new FilmPass(intensity, grayscale).effect(time),
      });
      pass.render(reference, writeTarget, sourceRead, 0, false);
    }).finally(() => {
      pass.dispose();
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
  // both, so this row must equal `film-time-a` exactly on both engines.
  await filmRow("film-time-repeat", "time", [0.25, 0.5], 1, false, 0.25);

  // --- DotScreenShader: tDiffuse, tSize, center, angle, scale -----------
  /**
   * A uniform-colour source of `width` x `height` on both engines. Uniform is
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
    const texture = new THREE.DataTexture(
      Uint16Array.from(image.flat(), (value) =>
        THREE.DataUtils.toHalfFloat(value),
      ),
      width,
      height,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    texture.minFilter = THREE.NearestFilter;
    texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    return {
      surface,
      read: readTarget(texture, width, height),
      texture,
    };
  };
  const flatSmall = flatSource(4, 2);
  const flatLarge = flatSource(8, 4);
  /** `size` selects which uniform source a row samples; null keeps the shaded one. */
  const dotsRow = (id, uniform, values, center, angle, scale, flat = null) => {
    const pass = new ThreeDotScreenPass(
      new THREE.Vector2(center[0], center[1]),
      angle,
      scale,
    );
    return capture(id, "DotScreenShader", uniform, values, () => {
      native.renderEffect({
        kind: "effect",
        source: (flat?.surface ?? source).colorTexture,
        target: destination,
        effect: new DotScreenPass(
          { x: center[0], y: center[1] },
          angle,
          scale,
        ).effect(flat?.surface.width ?? WIDTH, flat?.surface.height ?? HEIGHT),
      });
      pass.render(reference, writeTarget, flat?.read ?? sourceRead, 0, false);
    }).finally(() => {
      pass.dispose();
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
    const pass = new ShaderPass(DigitalGlitch);
    const displacement = new THREE.DataTexture(
      Float32Array.from(DISPLACEMENT),
      4,
      4,
      THREE.RedFormat,
      THREE.FloatType,
    );
    displacement.minFilter = THREE.NearestFilter;
    displacement.magFilter = THREE.NearestFilter;
    displacement.needsUpdate = true;
    pass.uniforms.tDisp.value = displacement;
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
      for (const [key, value] of Object.entries({
        amount: settings.amount,
        angle: settings.angle,
        seed: settings.seed,
        seed_x: settings.seedX,
        seed_y: settings.seedY,
        distortion_x: settings.distortionX,
        distortion_y: settings.distortionY,
        col_s: settings.bandWidth,
      }))
        pass.uniforms[key].value = value;
      pass.uniforms.byp.value = bypass ?? 0;
      pass.render(reference, writeTarget, sourceRead, 0, false);
    }).finally(() => {
      displacement.dispose();
      pass.dispose();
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
  /** One row: `old`/`newest` are the r187 read targets, `history`/`current` the fourJS frames. */
  const afterimageRow = (
    id,
    uniform,
    values,
    damp,
    old,
    newest,
    history = previous,
    current = latest,
  ) => {
    const pass = new ShaderPass(AfterimageShader, "tNew");
    pass.uniforms.damp.value = damp;
    pass.uniforms.tOld.value = old.texture;
    return capture(id, "AfterimageShader", uniform, values, () => {
      const composite = new AfterimagePass(damp);
      composite.render(native, history, destination);
      composite.render(native, current, destination);
      composite.dispose();
      pass.render(reference, writeTarget, newest, 0, false);
    }).finally(() => {
      pass.dispose();
    });
  };
  await afterimageRow(
    "afterimage-damp-half",
    "damp",
    [0.5, 0.9],
    0.5,
    previousRead,
    latestRead,
  );
  await afterimageRow(
    "afterimage-damp-high",
    "damp",
    [0.5, 0.9],
    0.9,
    previousRead,
    latestRead,
  );
  await afterimageRow(
    "afterimage-damp-zero",
    "damp",
    [0, 1],
    0,
    previousRead,
    latestRead,
  );
  await afterimageRow(
    "afterimage-damp-one",
    "damp",
    [0, 1],
    1,
    previousRead,
    latestRead,
  );
  // `tNew` alone: `tOld` and `damp` are fixed, so the only thing that moves
  // between these two rows is which image is the newest frame.
  await afterimageRow(
    "afterimage-tnew-history",
    "tNew",
    [0, 1],
    0.75,
    previousRead,
    previousRead,
    previous,
    previous,
  );
  await afterimageRow(
    "afterimage-tnew-latest",
    "tNew",
    [0, 1],
    0.75,
    previousRead,
    latestRead,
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
    latestRead,
    previousRead,
    latest,
    previous,
  );

  source.dispose();
  previous.dispose();
  latest.dispose();
  destination.dispose();
  sourceTexture.dispose();
  previousTexture.dispose();
  latestTexture.dispose();
  sourceRead.dispose();
  previousRead.dispose();
  latestRead.dispose();
  flatSmall.surface.dispose();
  flatSmall.read.dispose();
  flatSmall.texture.dispose();
  flatLarge.surface.dispose();
  flatLarge.read.dispose();
  flatLarge.texture.dispose();
  writeTarget.dispose();
  native.dispose();
  reference.dispose();
  return rows;
}

window.addonFilmProbe = probe;
document.body.dataset.addonFilm = "ready";
