/**
 * Independent expected values and row schedule for the r187 colour-family
 * add-on comparisons.
 *
 * This file imports no renderer and no fourJS package: every number is plain
 * arithmetic over the known input image and the uniforms a row names. Both
 * `addon-color-page.mjs` and `addon-color-check.ts` import the same
 * {@link COLOR_ROWS} schedule, so the fixture cannot quietly draw a different
 * uniform value from the one the oracle predicts.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the order both sides are read back: row 0 is
 * the **bottom** row. fourJS's `readPixels` returns that order on both
 * backends, and the r187 side of every row is its **WebGL** renderer reading
 * its own render target, which is bottom-up by definition. No row treats one
 * backend's row 0 as the other's.
 *
 * ## Why these five modules are exact
 *
 * `BrightnessContrastShader`, `ColorCorrectionShader`, `ColorifyShader` and
 * `ExposureShader` have no hash, no texture jitter and no free sample: every
 * output is a closed-form function of the sampled texel and the uniforms, and
 * this oracle reproduces each from `uv` alone.
 *
 * `HueSaturationShader` is a closed form too, but the two engines evaluate the
 * same one differently: fourJS bakes the rotation weights on the CPU in double
 * precision (`createHueSaturationEffect`) and the shader only multiplies and
 * adds, while r187's fragment source calls `sin`/`cos` **on the GPU** and also
 * bakes the literal `3.14159265` for pi where fourJS uses `Math.PI`. The GPU
 * trig error is the larger of the two — measured at up to 1.16e-4 over u in
 * `(0, pi)` on the Chromium project
 * rows' arguments — so this file predicts each side with its own arithmetic
 * ({@link R187_HUE_PI} and a {@link TRIG_DEVIATION} term for r187, `Math.PI`
 * and no trig term for fourJS) and {@link hueSaturationTolerance} carries that
 * one deviation as a structural term rather than a wide constant.
 */

/** Source width in texels. */
export const WIDTH = 8;
/** Source height in texels. */
export const HEIGHT = 4;
/** The magenta every destination is cleared to before a row is drawn. */
export const CLEAR = [1, 0, 1, 1];

/**
 * The six non-neutral channel values the source is built from, `2/16` through
 * `7/16`. Each is a multiple of 1/16, so every texel is exact in a half float:
 * the `rgba16float` source holds the same value on both sides with no upload
 * rounding. Nothing is above `7/16`, which keeps `pow` inputs inside the range
 * where `x ** 4` stays comfortably normal in a half float.
 */
const PALETTE = [2, 3, 4, 5, 6, 7].map((value) => value / 16);

/**
 * One input texel. `(0, 0)` is neutral grey, which the hue rows must leave
 * alone; every other texel carries three distinct palette channels, so a
 * channel permutation or a dropped channel cannot pass. Alpha varies as well,
 * so a shader that wrote an opaque pixel fails. The pattern is asymmetric in
 * both axes, so a mirrored sampler cannot pass either.
 */
export function sourceTexel(bx, by) {
  if (bx === 0 && by === 0) return [0.5, 0.5, 0.5, 1];
  const i = by * WIDTH + bx;
  const base = (i * 3) % 6;
  const slots = [base, (base + 4) % 6, (base + 2) % 6];
  const rotation = i % 3;
  return [
    PALETTE[slots[rotation % 3]],
    PALETTE[slots[(rotation + 1) % 3]],
    PALETTE[slots[(rotation + 2) % 3]],
    [0.5, 0.75, 1, 0.25][i % 4],
  ];
}

/** The input image in readback order. */
export function sourceImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(sourceTexel(bx, by));
  return texels;
}

/** The texels every row is sampled at, off-axis in both directions. */
export const TEXELS = [
  ["grey", 0, 0],
  ["saturated", 3, 1],
  ["corner", 6, 2],
  ["edge", 5, 3],
];

/** The half-float unit near `value`: 1/1024 of its leading bit. */
export function channelUnit(value) {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/** Rec. 709 linear-light luminance, the weights r187's `luminance` prints. */
export function luminance(rgb) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/**
 * `BrightnessContrastShader`'s output: add `brightness`, then scale about the
 * `0.5` pivot with r187's two contrast branches — divide by `1 - contrast`
 * above zero, multiply by `1 + contrast` at or below it. Alpha is untouched.
 */
export function brightnessContrastExpected({ base, brightness, contrast }) {
  const rgb = [0, 1, 2].map((i) => {
    const value = base[i] + brightness;
    return contrast > 0
      ? (value - 0.5) / (1 - contrast) + 0.5
      : (value - 0.5) * (1 + contrast) + 0.5;
  });
  return [rgb[0], rgb[1], rgb[2], base[3]];
}

/**
 * The literal r187's `HueSaturationShader` bakes for pi. fourJS multiplies by
 * `Math.PI`; the two differ by about 1e-9 relative, well below the GPU trig
 * error below, but the oracle reproduces each side's own constant rather than
 * checking either against the other's.
 */
export const R187_HUE_PI = 3.14159265;

/**
 * The largest deviation this VM's software GPUs showed from the correctly
 * rounded `sin`/`cos` over `u in (0, pi)` (which covers every hue row angle),
 * measured rather than assumed: a 4096 x 1 full-screen GLSL pass writing
 * `sin(u)` and `cos(u)` into a float render target differed from
 * `Math.sin`/`Math.cos` by at most **1.16e-4** on the Chromium project
 * (SwiftShader). {@link TRIG_DEVIATION} is `2^-13`, the next power of two
 * above that measurement.
 *
 * fourJS does not need it: `createHueSaturationEffect` bakes its rotation
 * weights on the CPU in double precision and the shader only multiplies and
 * adds, so fourJS's own rows are exact. It is r187's fragment source that calls
 * `sin`/`cos` on the GPU, and this is that call's error.
 */
export const TRIG_DEVIATION = 2 ** -13;

/**
 * `HueSaturationShader`'s output: one RGB rotation whose weights come from
 * `hue` as half a turn, then a signed mix toward the rotated channel mean.
 * `saturation > 0` uses r187's `1 - 1 / (1.001 - saturation)`; zero and below
 * use `-saturation`.
 *
 * `pi` selects the constant: {@link R187_HUE_PI} for the r187 shader, the
 * default `Math.PI` for fourJS.
 */
export function hueSaturationExpected({ base, hue, saturation, pi = Math.PI }) {
  const angle = hue * pi;
  const s = Math.sin(angle),
    c = Math.cos(angle);
  const weights = [
    (2 * c + 1) / 3,
    (-Math.sqrt(3) * s - c + 1) / 3,
    (Math.sqrt(3) * s - c + 1) / 3,
  ];
  const dot = (rgb, w) => rgb[0] * w[0] + rgb[1] * w[1] + rgb[2] * w[2];
  const rotated = [
    dot(base, weights),
    dot(base, [weights[2], weights[0], weights[1]]),
    dot(base, [weights[1], weights[2], weights[0]]),
  ];
  const mean = (rotated[0] + rotated[1] + rotated[2]) / 3;
  const mix = hueMix(saturation);
  const rgb = rotated.map((value) => value + (mean - value) * mix);
  return [rgb[0], rgb[1], rgb[2], base[3]];
}

/** The saturation mix factor `HueSaturationShader` uses for `saturation`. */
export function hueMix(saturation) {
  return saturation > 0 ? 1 - 1 / (1.001 - saturation) : -saturation;
}

/**
 * The `HueSaturationShader` row tolerance for a channel whose value the oracle
 * predicts as `value`, at input `base` and saturation `saturation`.
 *
 * Two terms, both derived from the shader's structure rather than from the
 * row's peak:
 *
 * 1. the half-float write unit of the channel's own value;
 * 2. the GPU trig error {@link TRIG_DEVIATION}, amplified exactly as the shader
 *    amplifies it: a weight moves by at most `2T/3`, a rotated channel by
 *    `sum(|base|)` times that, and the final mix by `|1 - mix| + |mix|` (the
 *    rotated value and the channel mean carry the same bound).
 *
 * fourJS's own rows use term 1 only — it bakes the weights on the CPU — so pass
 * `trigError: 0` for the fourJS prediction.
 */
export function hueSaturationTolerance({
  base,
  saturation,
  value,
  trigError = TRIG_DEVIATION,
}) {
  const mix = hueMix(saturation);
  const magnitude = base[0] + base[1] + base[2];
  const amplification =
    (Math.abs(1 - mix) + Math.abs(mix)) * magnitude * (2 / 3);
  return channelUnit(value) * (1 + Math.abs(value)) + amplification * trigError;
}

/**
 * `ColorCorrectionShader`'s output: `multiply * (rgb + add) ** power`, per
 * channel. Every exponent is a small positive integer, so the pinned GLSL
 * compilers strength-reduce the power to exact multiplies on both engines —
 * including for the two rows that deliberately drive a base to zero
 * (`cc-pow-zero-base`) and negative (`cc-pow-negative-base`), where the oracle's
 * `**` predicts the same exact integer power rather than an undefined value.
 */
export function colorCorrectionExpected({ base, power, multiply, add }) {
  return [0, 1, 2]
    .map((i) => multiply[i] * (base[i] + add[i]) ** power[i])
    .concat(base[3]);
}

/** `ColorifyShader`'s output: Rec. 709 luminance times the tint, alpha kept. */
export function colorifyExpected(base, color) {
  const value = luminance(base);
  return [value * color[0], value * color[1], value * color[2], base[3]];
}

/** `ExposureShader`'s output: linear RGB times `exposure`, alpha kept. */
export function exposureExpected(base, exposure) {
  return [base[0] * exposure, base[1] * exposure, base[2] * exposure, base[3]];
}

/**
 * The uniform values every row runs with. `values` is the pair a row belongs
 * to — descriptive only, so a reader can see which two settings a pair
 * compares; `settings` is what both engines are asked to draw.
 *
 * The pairs are chosen so each uniform moves at least one sampled channel by
 * well over a half-float unit, and every `settings` object carries a non-flat
 * baseline for the uniforms it is not varying (so a row is never the identity
 * shader by accident, except where the identity itself is the point).
 */
export const COLOR_ROWS = [
  // --- BrightnessContrastShader: brightness, contrast --------------------
  {
    id: "bc-brightness-zero",
    module: "BrightnessContrastShader",
    uniform: "brightness",
    values: [0, 0.25],
    settings: { brightness: 0, contrast: 0.5 },
  },
  {
    id: "bc-brightness-quarter",
    module: "BrightnessContrastShader",
    uniform: "brightness",
    values: [0, 0.25],
    settings: { brightness: 0.25, contrast: 0.5 },
  },
  {
    id: "bc-contrast-lower",
    module: "BrightnessContrastShader",
    uniform: "contrast",
    values: [-0.5, 0.75],
    settings: { brightness: 0.125, contrast: -0.5 },
  },
  {
    id: "bc-contrast-higher",
    module: "BrightnessContrastShader",
    uniform: "contrast",
    values: [-0.5, 0.75],
    settings: { brightness: 0.125, contrast: 0.75 },
  },
  {
    id: "bc-contrast-zero",
    module: "BrightnessContrastShader",
    uniform: "contrast",
    values: [-0.5, 0, 0.75],
    settings: { brightness: 0.125, contrast: 0 },
  },
  // --- HueSaturationShader: hue, saturation ------------------------------
  {
    id: "hs-hue-zero",
    module: "HueSaturationShader",
    uniform: "hue",
    values: [0, 0.25, 0.5],
    settings: { hue: 0, saturation: 0.25 },
  },
  {
    id: "hs-hue-quarter",
    module: "HueSaturationShader",
    uniform: "hue",
    values: [0, 0.25, 0.5],
    settings: { hue: 0.25, saturation: 0.25 },
  },
  {
    id: "hs-hue-half",
    module: "HueSaturationShader",
    uniform: "hue",
    values: [0, 0.25, 0.5],
    settings: { hue: 0.5, saturation: 0.25 },
  },
  {
    id: "hs-hue-negative",
    module: "HueSaturationShader",
    uniform: "hue",
    values: [-1, 0.25, 0.5],
    settings: { hue: -1, saturation: 0.25 },
  },
  {
    id: "hs-saturation-lower",
    module: "HueSaturationShader",
    uniform: "saturation",
    values: [-0.5, 0, 0.5],
    settings: { hue: 0.25, saturation: -0.5 },
  },
  {
    id: "hs-saturation-zero",
    module: "HueSaturationShader",
    uniform: "saturation",
    values: [-0.5, 0, 0.5],
    settings: { hue: 0.25, saturation: 0 },
  },
  {
    id: "hs-saturation-higher",
    module: "HueSaturationShader",
    uniform: "saturation",
    values: [-0.5, 0, 0.5],
    settings: { hue: 0.25, saturation: 0.5 },
  },
  {
    id: "hs-saturation-extreme",
    module: "HueSaturationShader",
    uniform: "saturation",
    values: [-0.5, 0, 1],
    settings: { hue: 0.25, saturation: 1 },
  },
  // --- ColorCorrectionShader: powRGB, mulRGB, addRGB ---------------------
  {
    id: "cc-pow-one",
    module: "ColorCorrectionShader",
    uniform: "powRGB",
    values: [
      [1, 1, 1],
      [2, 2, 2],
      [1, 2, 4],
    ],
    settings: {
      power: [1, 1, 1],
      multiply: [1, 0.5, 1],
      add: [0.125, 0.25, 0],
    },
  },
  {
    id: "cc-pow-square",
    module: "ColorCorrectionShader",
    uniform: "powRGB",
    values: [
      [1, 1, 1],
      [2, 2, 2],
      [1, 2, 4],
    ],
    settings: {
      power: [2, 2, 2],
      multiply: [1, 0.5, 1],
      add: [0.125, 0.25, 0],
    },
  },
  {
    id: "cc-pow-mixed",
    module: "ColorCorrectionShader",
    uniform: "powRGB",
    values: [
      [1, 1, 1],
      [2, 2, 2],
      [1, 2, 4],
    ],
    settings: {
      power: [1, 2, 4],
      multiply: [1, 0.5, 1],
      add: [0.125, 0.25, 0],
    },
  },
  {
    id: "cc-multiply-warm",
    module: "ColorCorrectionShader",
    uniform: "mulRGB",
    values: [
      [0.5, 1, 2],
      [1, 0.5, 0.25],
    ],
    settings: {
      power: [1, 2, 4],
      multiply: [0.5, 1, 2],
      add: [0.125, 0.25, 0],
    },
  },
  {
    id: "cc-multiply-cool",
    module: "ColorCorrectionShader",
    uniform: "mulRGB",
    values: [
      [0.5, 1, 2],
      [1, 0.5, 0.25],
    ],
    settings: {
      power: [1, 2, 4],
      multiply: [1, 0.5, 0.25],
      add: [0.125, 0.25, 0],
    },
  },
  {
    id: "cc-add-red",
    module: "ColorCorrectionShader",
    uniform: "addRGB",
    values: [
      [0.125, 0, 0],
      [0, 0.25, 0.125],
    ],
    settings: {
      power: [1, 2, 4],
      multiply: [1, 0.5, 1],
      add: [0.125, 0, 0],
    },
  },
  {
    id: "cc-add-green-blue",
    module: "ColorCorrectionShader",
    uniform: "addRGB",
    values: [
      [0.125, 0, 0],
      [0, 0.25, 0.125],
    ],
    settings: {
      power: [1, 2, 4],
      multiply: [1, 0.5, 1],
      add: [0, 0.25, 0.125],
    },
  },
  {
    id: "cc-pow-zero-base",
    module: "ColorCorrectionShader",
    uniform: "powRGB",
    values: [
      [2, 2, 2],
      [1, 2, 4],
    ],
    settings: {
      power: [2, 2, 2],
      multiply: [1, 0.5, 1],
      add: [-0.375, 0.25, 0],
    },
  },
  {
    id: "cc-pow-negative-base",
    module: "ColorCorrectionShader",
    uniform: "powRGB",
    values: [
      [2, 2, 2],
      [1, 2, 4],
    ],
    settings: {
      power: [2, 2, 2],
      multiply: [1, 0.5, 1],
      add: [-0.5, 0.25, 0],
    },
  },
  // --- ColorifyShader: color --------------------------------------------
  {
    id: "colorify-white",
    module: "ColorifyShader",
    uniform: "color",
    values: [
      [1, 1, 1],
      [0.5, 0.75, 1],
      [1, 0.5, 0.25],
    ],
    settings: { color: [1, 1, 1] },
  },
  {
    id: "colorify-midnight",
    module: "ColorifyShader",
    uniform: "color",
    values: [
      [1, 1, 1],
      [0.5, 0.75, 1],
      [1, 0.5, 0.25],
    ],
    settings: { color: [0.5, 0.75, 1] },
  },
  {
    id: "colorify-ember",
    module: "ColorifyShader",
    uniform: "color",
    values: [
      [1, 1, 1],
      [0.5, 0.75, 1],
      [1, 0.5, 0.25],
    ],
    settings: { color: [1, 0.5, 0.25] },
  },
  // --- ExposureShader: exposure -----------------------------------------
  {
    id: "exposure-half",
    module: "ExposureShader",
    uniform: "exposure",
    values: [0.5, 2],
    settings: { exposure: 0.5 },
  },
  {
    id: "exposure-double",
    module: "ExposureShader",
    uniform: "exposure",
    values: [0.5, 2],
    settings: { exposure: 2 },
  },
  {
    id: "exposure-zero",
    module: "ExposureShader",
    uniform: "exposure",
    values: [0, 64],
    settings: { exposure: 0 },
  },
  {
    id: "exposure-large",
    module: "ExposureShader",
    uniform: "exposure",
    values: [0, 64],
    settings: { exposure: 64 },
  },
  // Exposure gains below and above unity, a channel-isolating tint, and a
  // mixed-grade pass with a zero gain. The latter keeps the additive floor.
  ...[0.25, 1.5, 4].map((exposure) => ({
    id: "grade-exposure-" + String(exposure),
    module: "ExposureShader",
    uniform: "exposure",
    values: [0.25, 1.5, 4],
    settings: { exposure },
  })),
  ...[
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map((color, index) => ({
    id: "grade-primary-" + String(index),
    module: "ColorifyShader",
    uniform: "color",
    values: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    settings: { color },
  })),
  ...[
    [1, 1, 1],
    [0, 1, 2],
  ].map((multiply, index) => ({
    id: "grade-gain-" + String(index),
    module: "ColorCorrectionShader",
    uniform: "mulRGB",
    values: [
      [1, 1, 1],
      [0, 1, 2],
    ],
    settings: { power: [2, 1, 2], multiply, add: [0.125, 0, 0.25] },
  })),
];
