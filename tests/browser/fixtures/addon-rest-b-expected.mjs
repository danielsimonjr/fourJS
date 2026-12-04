/**
 * Independent expected values for the remaining r187 shader add-ons (#1409d-b,
 * the last family of #1409).
 *
 * This file imports no renderer and no fourJS package: every number is plain
 * arithmetic over the known input image, the row schedule, and the uniform
 * values a row names. `addon-rest-b-page.mjs` imports the same image and the
 * same row schedule, so the pixels both engines are asked to produce are the
 * ones this file describes, and neither side can drift away from the other.
 *
 * The palette image, its texel addresses, the sampled texels, the clear colour
 * and the helpers that compute them are the film family's
 * (`addon-film-expected.mjs`); `sampleImageAt`, `sampleImageNearestAt` and the
 * convolution accumulator are the blur family's (`addon-blur-expected.mjs`).
 * Nothing is re-derived here that a merged family already computes exactly, and
 * no helper is duplicated.
 *
 * ## What each module is, and why its row is exact
 *
 * The seven screen-space modules this page draws, plus seventeen scene passes
 * documented in {@link SCENE_MODULES}, fall into three shapes:
 *
 * 1. **Closed-form screen-space filters.** `FocusShader`, `FreiChenShader`,
 *    `SobelOperatorShader`, `NormalMapShader` and `TriangleBlurShader` are a
 *    fixed function of the source texels around a sampled coordinate. The
 *    first four are pure arithmetic over named texels. `TriangleBlurShader`
 *    matches r187's `rand(uv)` on the GPU (`mod(dot(uv,(12.9898,78.233)),PI)`)
 *    but the hash is not reproducible on the CPU, so the oracle fits each
 *    engine's tap offset from its rendered pixel and predicts every other term
 *    — twenty-one tap positions, weights and normalisation — from that offset.
 * 2. **Output transforms.** `ACESFilmicToneMappingShader` and `OutputShader`
 *    apply a named, closed-form tone curve and an sRGB transfer to one sampled
 *    texel. Both are computed here in double precision from the shader's own
 *    constants. `OutputShader`'s sRGB step uses r187's literal `0.41666`
 *    exponent, not `1/2.4`, and that difference is measured and asserted.
 * 3. **Scene-simulation passes.** The seventeen remaining modules
 *    (`BokehShader`, `BokehShader2`, `DOFMipMapShader`, `DepthLimitedBlurShader`,
 *    `FXAAShader`, `GTAOShader`, `SSAOShader`, `SAOShader`, `SSRShader`,
 *    `PoissonDenoiseShader`, `SMAAShader`, `HalftoneShader`,
 *    `SubsurfaceScatteringShader`, `ToonShader`, `VelocityShader`,
 *    `VolumeShader` and `WaterRefractionShader`) consume depth, normal, noise,
 *    cubemap or scene-graph inputs that fourJS does not expose through the
 *    screen-effect pipeline this fixture builds. Each one is listed in
 *    {@link SCENE_MODULES} with the reason, and the table in
 *    `docs/R187-SHADER-ADDONS.md` names the merged fixture that exercises it.
 *    They are **not** marked done on the strength of this page.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the order both sides are read back: row 0 is the
 * **bottom** row, as in the film family's oracle.
 */

import {
  channelUnit,
  CLEAR,
  HEIGHT,
  luminance,
  sourceImage,
  sourceTexel,
  TEXELS,
  texelUv,
  WIDTH,
} from "./addon-film-expected.mjs";
import { sampleImageAt, sampleImageNearestAt } from "./addon-blur-expected.mjs";

export {
  CLEAR,
  HEIGHT,
  TEXELS,
  WIDTH,
  channelUnit,
  luminance,
  sourceImage,
  sourceTexel,
  texelUv,
};

/** The palette source sampled with linear filtering and clamp-to-edge. */
const atSource = (bx, by) => sourceTexel(bx, by);

/** The palette source sampled with nearest filtering and clamp-to-edge. */
const atSourceNearest = (bx, by) => sourceTexel(bx, by);

/**
 * The half-float write-unit tolerance every exact row carries: one unit of the
 * value's own magnitude plus one, where an `rgba16float` write quantises. Not a
 * fraction of a row's peak, so a small correct value and a large correct value
 * are held to the same relative standard — the same rule the merged families
 * use.
 */
export function tolerance(value) {
  return channelUnit(value) * (1 + Math.abs(value));
}

// ---------------------------------------------------------------------------
// FocusShader
// ---------------------------------------------------------------------------

/**
 * The seven off-centre directions `FocusShader` samples at, in the shader's own
 * order (`0.111964, 0.993712` first). They are the only free-looking numbers in
 * the shader; the rest is arithmetic.
 */
export const FOCUS_OFFSETS = [
  [0.111964, 0.993712],
  [0.846724, 0.532032],
  [0.943883, -0.330279],
  [0.330279, -0.943883],
  [-0.532032, -0.846724],
  [-0.993712, -0.111964],
  [-0.707107, 0.707107],
];

/**
 * `FocusShader`'s output for one texel: seven taps at `screenWidth`,
 * `screenHeight`, `sampleDistance` and `waveFactor` step the sampled coordinate
 * outward, the running `add` sums all eight samples, the running `color` keeps
 * the sample with the lowest blue, and the two are mixed by the squared centre
 * distance. Every tap is a linear sample of the palette, so the value is exact
 * apart from the half-float write.
 *
 * The arithmetic is the shader's own, transcribed once: the tap length is
 * `(waveFactor * 100 + dot(vin, vin) * 2) * sampleDistance * 4` in **texels**,
 * `vin = (uv - 0.5) * 1.4`, and `sample_dist` is `dot(vin, vin) * 2`.
 */
export function focusExpected(
  bx,
  by,
  { width, height, sampleDistance, waveFactor },
) {
  const [u, v] = texelUv(bx, by);
  const vin = [(u - 0.5) * 1.4, (v - 0.5) * 1.4];
  const sampleDist = (vin[0] * vin[0] + vin[1] * vin[1]) * 2;
  const length = (waveFactor * 100 + sampleDist) * sampleDistance * 4;
  const step = [length / width, length / height];
  let add = sampleImageAt(atSource, u, v);
  let color = add;
  for (const [dx, dy] of FOCUS_OFFSETS) {
    const tap = sampleImageAt(atSource, u + dx * step[0], v + dy * step[1]);
    add = [0, 1, 2, 3].map((c) => add[c] + tap[c]);
    if (tap[2] < color[2]) color = tap;
  }
  const mean = add.map((c) => c / 8);
  const mixT = sampleDist * 0.5;
  const rgb = [0, 1, 2].map((c) => {
    const sharp = color[c] * 2 - mean[c];
    return sharp + (mean[c] - sharp) * (1 - mixT);
  });
  return [0, 1, 2].map((c) => rgb[c] * rgb[c] * 0.95 + rgb[c]).concat([1]);
}

// ---------------------------------------------------------------------------
// FreiChenShader and SobelOperatorShader
// ---------------------------------------------------------------------------

/** The nine Frei-Chen masks, in the shader's order `g0`…`g8`, column-major. */
const FREI_CHEN = [
  [
    0.3535533845424652, 0, -0.3535533845424652, 0.5, 0, -0.5,
    0.3535533845424652, 0, -0.3535533845424652,
  ],
  [
    0.3535533845424652, 0.5, 0.3535533845424652, 0, 0, 0, -0.3535533845424652,
    -0.5, -0.3535533845424652,
  ],
  [
    0, 0.3535533845424652, -0.5, -0.3535533845424652, 0, 0.3535533845424652,
    0.5, -0.3535533845424652, 0,
  ],
  [
    0.5, -0.3535533845424652, 0, -0.3535533845424652, 0, 0.3535533845424652, 0,
    0.3535533845424652, -0.5,
  ],
  [0, -0.5, 0, 0.5, 0, 0.5, 0, -0.5, 0],
  [-0.5, 0, 0.5, 0, 0, 0, 0.5, 0, -0.5],
  [
    0.1666666716337204, -0.3333333432674408, 0.1666666716337204,
    -0.3333333432674408, 0.6666666865348816, -0.3333333432674408,
    0.1666666716337204, -0.3333333432674408, 0.1666666716337204,
  ],
  [
    -0.3333333432674408, 0.1666666716337204, -0.3333333432674408,
    0.1666666716337204, 0.6666666865348816, 0.1666666716337204,
    -0.3333333432674408, 0.1666666716337204, -0.3333333432674408,
  ],
  [
    0.3333333432674408, 0.3333333432674408, 0.3333333432674408,
    0.3333333432674408, 0.3333333432674408, 0.3333333432674408,
    0.3333333432674408, 0.3333333432674408, 0.3333333432674408,
  ],
];

/**
 * `FreiChenShader`'s output for one texel: the 3x3 neighbourhood's RGB vector
 * lengths convolved with each of the nine masks, then the edge-energy ratio
 * `sqrt(M / S)` written opaquely to all three channels. The masks are the
 * shader's own literals, including its float32 rounding (`0.16666667…`).
 */
export function freiChenExpected(bx, by, { width, height }) {
  const [u, v] = texelUv(bx, by);
  const tx = 1 / width;
  const ty = 1 / height;
  const intensity = Array.from({ length: 3 }, (_, col) =>
    Array.from({ length: 3 }, (_, row) => {
      const t = sampleImageAt(atSource, u + tx * (col - 1), v + ty * (row - 1));
      return Math.hypot(t[0], t[1], t[2]);
    }),
  );
  const cnv = FREI_CHEN.map((mask) => {
    let sum = 0;
    for (let col = 0; col < 3; col++)
      for (let row = 0; row < 3; row++)
        sum += mask[col * 3 + row] * intensity[col][row];
    return sum * sum;
  });
  const primary = cnv[0] + cnv[1] + cnv[2] + cnv[3];
  const total = cnv[4] + cnv[5] + cnv[6] + cnv[7] + cnv[8] + primary;
  const edge = Math.sqrt(primary / total);
  return [edge, edge, edge, 1];
}

/**
 * `SobelOperatorShader`'s output for one texel: the red channel of the 3x3
 * neighbourhood convolved with the `Gx`/`Gy` kernels, the gradient magnitude
 * written opaquely to all three channels.
 */
export function sobelExpected(bx, by, { width, height }) {
  const [u, v] = texelUv(bx, by);
  const tx = 1 / width;
  const ty = 1 / height;
  const red = (col, row) =>
    sampleImageAt(atSource, u + tx * col, v + ty * row)[0];
  const gx =
    -red(-1, -1) -
    2 * red(0, -1) -
    red(1, -1) +
    red(-1, 1) +
    2 * red(0, 1) +
    red(1, 1);
  const gy =
    -red(-1, -1) -
    2 * red(-1, 0) -
    red(-1, 1) +
    red(1, -1) +
    2 * red(1, 0) +
    red(1, 1);
  const edge = Math.hypot(gx, gy);
  return [edge, edge, edge, 1];
}

/**
 * `NormalMapShader`'s output for one texel: forward differences of the red
 * channel at `resolution` scale, the vector `(val - valU, val - valV, height)`
 * normalised and encoded `0.5 * v + 0.5`, opaque. `scale` is declared by the
 * module but the r187 fragment never reads it, so it varies nothing and its row
 * is the module's `height` row — see `docs/R187-SHADER-ADDONS.md`.
 */
export function normalMapExpected(bx, by, { width, height, normalZ }) {
  const [u, v] = texelUv(bx, by);
  const at = (du, dv) => sampleImageAt(atSource, u + du, v + dv)[0];
  const value = at(0, 0);
  const alongU = at(1 / width, 0);
  const alongV = at(0, 1 / height);
  const x = value - alongU;
  const y = value - alongV;
  const z = normalZ;
  const length = Math.hypot(x, y, z);
  return [
    0.5 * (x / length) + 0.5,
    0.5 * (y / length) + 0.5,
    0.5 * (z / length) + 0.5,
    1,
  ];
}

// ---------------------------------------------------------------------------
// TriangleBlurShader
// ---------------------------------------------------------------------------

/**
 * The 21 tap fractions `(t + offset - 0.5) / 10` for one texel's shader offset
 * `offset`, which is r187's `rand(vUv)` in `[0, 1)`.
 */
export function triangleFractions(offset) {
  const fractions = [];
  for (let t = -10; t <= 10; t++) fractions.push((t + offset - 0.5) / 10);
  return fractions;
}

/**
 * `TriangleBlurShader`'s output for one texel from an explicit tap offset
 * `o = rand(vUv)`: the 21 taps `uv + delta * percent`, the triangular weights
 * `1 - |percent|`, and the division by their sum.
 *
 * The GPU `sin` behind r187's `rand()` is not the CPU's, so this oracle cannot
 * reproduce the hash from `uv` alone. It is driven by the offset
 * {@link fitTriangleOffset} recovers from a rendered pixel; predicting every
 * channel from that single offset pins the kernel while fourJS and r187 still
 * agree bit-for-bit in the cross-engine step.
 */
export function triangleBlurExpected(
  bx,
  by,
  { delta, offset, width = WIDTH, height = HEIGHT },
) {
  const [u, v] = texelUv(bx, by);
  let color = [0, 0, 0, 0];
  let total = 0;
  for (const percent of triangleFractions(offset)) {
    const weight = 1 - Math.abs(percent);
    const tap = sampleImageAt(
      atSource,
      u + delta[0] * percent,
      v + delta[1] * percent,
      width,
      height,
    );
    color = color.map((c, i) => c + tap[i] * weight);
    total += weight;
  }
  return color.map((c) => c / total);
}

/**
 * The weight centroid of the twenty-one triangle taps for an offset `o`:
 * `P(o) = sum(w_i * p_i) / sum(w_i)`, where `p_i = (i + o - 0.5) / 10` for
 * `i = -10 … 10` and `w_i = 1 - |p_i|`. It is strictly decreasing in `o` over
 * `[0, 1)`, which is what makes the fitted offset unique.
 */
export function triangleNormalisedPosition(offset) {
  let weighted = 0;
  let total = 0;
  for (const percent of triangleFractions(offset)) {
    const weight = 1 - Math.abs(percent);
    weighted += weight * percent;
    total += weight;
  }
  return weighted / total;
}

/** The sum of the twenty-one tap weights for a tap offset — the shader's normaliser. */
export function triangleWeightSum(offset) {
  let total = 0;
  for (const percent of triangleFractions(offset))
    total += 1 - Math.abs(percent);
  return total;
}

/**
 * Fits the shader's tap offset `o` (`rand(vUv)`, in `[0, 1)`) to one engine's
 * rendered palette pixel.
 *
 * r187's `rand()` cannot be reproduced on the CPU (the GPU sine differs), so no
 * oracle here claims to know the hash from coordinates alone. What *is* exactly
 * known is everything the hash feeds: the
 * twenty-one tap fractions `(t + o - 0.5) / 10`, the triangular weights
 * `1 - |fraction|`, their normalisation, and the tap positions `uv + delta *
 * fraction`. A palette pixel is a function of `o` alone once `delta` and the
 * (exactly known) source are fixed, and it moves with `o` by about
 * `5 * |delta| * 0.0106` per unit — a few half-float units per hundredth of
 * `o` — so a bracket-and-refine search recovers the `o` the engine actually
 * used. Predicting **all four channels** of that texel from the single fitted
 * `o` is the assertion: a wrong weight, a missing normalisation, a wrong tap
 * direction or a dropped tap cannot satisfy it.
 *
 * Returns the offset and the largest per-channel residual of the best fit.
 */
export function fitTriangleOffset(observed, bx, by, delta) {
  const predict = (offset) => triangleBlurExpected(bx, by, { delta, offset });
  // Coarse scan: `o` enters only through the centroid, so the error is smooth
  // and unimodal; 512 steps bracket the minimum.
  let best = 0;
  let bestError = Infinity;
  for (let i = 0; i <= 512; i++) {
    const offset = i / 512;
    const prediction = predict(offset);
    const error = Math.max(
      ...[0, 1, 2, 3].map((c) => Math.abs(prediction[c] - observed[c])),
    );
    if (error < bestError) {
      bestError = error;
      best = offset;
    }
  }
  // Golden-section refine inside the bracketing cell.
  let low = Math.max(0, best - 1 / 256);
  let high = Math.min(1 - 2 ** -20, best + 1 / 256);
  for (let i = 0; i < 60; i++) {
    const a = low + (high - low) * 0.382;
    const b = low + (high - low) * 0.618;
    const pa = predict(a);
    const pb = predict(b);
    const ea = Math.max(
      ...[0, 1, 2, 3].map((c) => Math.abs(pa[c] - observed[c])),
    );
    const eb = Math.max(
      ...[0, 1, 2, 3].map((c) => Math.abs(pb[c] - observed[c])),
    );
    if (ea < eb) high = b;
    else low = a;
  }
  const offset = (low + high) / 2;
  const prediction = predict(offset);
  const residual = Math.max(
    ...[0, 1, 2, 3].map((c) => Math.abs(prediction[c] - observed[c])),
  );
  return { offset, residual, prediction };
}

// ---------------------------------------------------------------------------
// Output transforms: ACESFilmicToneMappingShader and OutputShader
// ---------------------------------------------------------------------------

/** The r187 ACES input matrix, column-major, as the shader prints it. */
const ACES_INPUT = [
  [0.59719, 0.076, 0.0284],
  [0.35458, 0.90834, 0.13383],
  [0.04823, 0.01566, 0.83777],
];
/** The r187 ACES output matrix, column-major. */
const ACES_OUTPUT = [
  [1.60475, -0.10208, -0.00327],
  [-0.53108, 1.10813, -0.07276],
  [-0.07367, -0.00605, 1.07602],
];

/** Multiplies a column-major 3x3 by a column vector, the way GLSL `mat3 * vec3` does. */
function mat3Times(matrix, vector) {
  return [0, 1, 2].map(
    (row) =>
      matrix[0][row] * vector[0] +
      matrix[1][row] * vector[1] +
      matrix[2][row] * vector[2],
  );
}

const saturate = (x) => Math.min(1, Math.max(0, x));

/**
 * `ACESFilmicToneMappingShader`'s output for one texel: the sampled RGB scaled
 * by `exposure / 0.6`, the r187 input matrix, the RRT/ODT fit, the output
 * matrix and the `[0, 1]` clamp, with alpha untouched. The exposure is applied
 * *before* the tone map, which is the shader's own order.
 *
 * The add-on shader writes the tone-mapped value **unencoded** — it has no sRGB
 * step at all. fourJS has no separate tone-map-only screen effect: its
 * `aces-filmic` operator lives inside the §60a output transform, which always
 * appends the sRGB encode. So the same operator is compared with each engine's
 * own transfer, which {@link acesFilmicExpected} and
 * {@link acesFilmicEncodedExpected} name separately rather than hiding behind
 * one number.
 */
export function acesFilmicExpected(base, exposure) {
  let v = [0, 1, 2].map((c) => base[c] * (exposure / 0.6));
  v = mat3Times(ACES_INPUT, v);
  v = [0, 1, 2].map((c) => {
    const a = v[c] * (v[c] + 0.0245786) - 0.000090537;
    const b = v[c] * (0.983729 * v[c] + 0.432951) + 0.238081;
    return a / b;
  });
  v = mat3Times(ACES_OUTPUT, v);
  return [saturate(v[0]), saturate(v[1]), saturate(v[2]), base[3]];
}

/**
 * The fourJS side of the ACES rows: the same tone map, then fourJS's own sRGB
 * encode (`1 / 2.4` exponent, odd-extended below zero, alpha untouched),
 * because that is what the output transform emits.
 */
export function acesFilmicEncodedExpected(base, exposure) {
  const toned = acesFilmicExpected(base, exposure);
  return [
    fourSrgbEncode(toned[0]),
    fourSrgbEncode(toned[1]),
    fourSrgbEncode(toned[2]),
    toned[3],
  ];
}

/**
 * r187 `sRGBTransferOETF`'s encode, with the literal `0.41666` exponent the
 * chunk prints — **not** `1 / 2.4`, which differs in the fifth decimal. The
 * fourJS output transform uses `1 / 2.4` (it is `linearToSrgb`'s curve), so
 * {@link SRGB_EXPONENT_DEVIATION} is the measured worst *source* difference
 * (below one half-float write unit, so it does not show up in pixels) and the
 * `OutputShader` row carries it for documentation.
 */
export function outputSrgbEncode(value) {
  const channel =
    value <= 0.0031308
      ? value * 12.92
      : Math.pow(value, 0.41666) * 1.055 - 0.055;
  return channel;
}

/** The fourJS `linearToSrgb` curve, `1 / 2.4` exponent, odd-extended below zero. */
export function fourSrgbEncode(value) {
  const magnitude = Math.abs(value);
  const encoded =
    magnitude <= 0.0031308
      ? magnitude * 12.92
      : Math.pow(magnitude, 1 / 2.4) * 1.055 - 0.055;
  return value < 0 ? -encoded : encoded;
}

/**
 * The measured worst *source* difference between r187's `0.41666` exponent and
 * `1 / 2.4` over `(0, 1]`: `6.2e-6`, rounded up to `2^-17` (~75× below one
 * half-float write unit, so rgba16float readback does not resolve it). The
 * `OutputShader` row still adds `1.055 * this` per channel so the documented
 * literal mismatch cannot inflate quietly.
 */
export const SRGB_EXPONENT_DEVIATION = 2 ** -17;

/**
 * `OutputShader`'s output for one texel with `LINEAR_TONE_MAPPING` and
 * `SRGB_TRANSFER`: the sampled RGB times `toneMappingExposure`, clamped to
 * `[0, 1]` (the `LinearToneMapping` saturate), then encoded with r187's sRGB
 * transfer, alpha untouched.
 */
export function outputShaderExpected(base, exposure) {
  return [
    outputSrgbEncode(saturate(base[0] * exposure)),
    outputSrgbEncode(saturate(base[1] * exposure)),
    outputSrgbEncode(saturate(base[2] * exposure)),
    base[3],
  ];
}

/**
 * The `OutputShader` row tolerance: the half-float write unit of the encoded
 * value, plus the exponent difference between r187's `0.41666` and the `1 / 2.4`
 * fourJS uses, amplified by `1.055` (the coefficient in front of the power).
 * Never a fraction of the row's peak.
 */
export function outputShaderTolerance(value) {
  return tolerance(value) + 1.055 * SRGB_EXPONENT_DEVIATION;
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/**
 * Every row this packet draws, in order. `values` pairs the two (or three)
 * uniform values a row belongs to and is descriptive only; `settings` is what
 * both engines are asked to draw. Rows name each uniform a module declares:
 *
 * - `FocusShader`: `screenWidth`, `screenHeight`, `sampleDistance`,
 *   `waveFactor`;
 * - `FreiChenShader`: `aspect`;
 * - `SobelOperatorShader`: `resolution`;
 * - `NormalMapShader`: `resolution`, `height` (its `scale` is unread by the
 *   r187 fragment, so it varies nothing and is documented rather than drawn);
 * - `TriangleBlurShader`: `delta`;
 * - `ACESFilmicToneMappingShader`: `exposure`;
 * - `OutputShader`: `toneMappingExposure`.
 */
export const REST_B_ROWS = [
  // --- FocusShader: screenWidth, screenHeight, sampleDistance, waveFactor --
  {
    id: "focus-width-eight",
    module: "FocusShader",
    uniform: "screenWidth",
    values: [8, 16],
    settings: { width: 8, height: 4, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-width-sixteen",
    module: "FocusShader",
    uniform: "screenWidth",
    values: [8, 16],
    settings: { width: 16, height: 4, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-height-four",
    module: "FocusShader",
    uniform: "screenHeight",
    values: [4, 8],
    settings: { width: 8, height: 4, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-height-eight",
    module: "FocusShader",
    uniform: "screenHeight",
    values: [4, 8],
    settings: { width: 8, height: 8, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-distance-half",
    module: "FocusShader",
    uniform: "sampleDistance",
    values: [0.05, 0.1],
    settings: { width: 8, height: 4, distance: 0.05, wave: 0 },
  },
  {
    id: "focus-distance-one",
    module: "FocusShader",
    uniform: "sampleDistance",
    values: [0.05, 0.1],
    settings: { width: 8, height: 4, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-wave-zero",
    module: "FocusShader",
    uniform: "waveFactor",
    values: [0, 0.0025],
    settings: { width: 8, height: 4, distance: 0.1, wave: 0 },
  },
  {
    id: "focus-wave-small",
    module: "FocusShader",
    uniform: "waveFactor",
    values: [0, 0.0025],
    settings: { width: 8, height: 4, distance: 0.1, wave: 0.0025 },
  },
  // --- FreiChenShader: aspect ---------------------------------------------
  {
    id: "freichen-8x4",
    module: "FreiChenShader",
    uniform: "aspect",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 8, height: 4 },
  },
  {
    id: "freichen-16x8",
    module: "FreiChenShader",
    uniform: "aspect",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 16, height: 8 },
  },
  // --- SobelOperatorShader: resolution -----------------------------------
  {
    id: "sobel-8x4",
    module: "SobelOperatorShader",
    uniform: "resolution",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 8, height: 4 },
  },
  {
    id: "sobel-16x8",
    module: "SobelOperatorShader",
    uniform: "resolution",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 16, height: 8 },
  },
  // --- NormalMapShader: resolution, height --------------------------------
  {
    id: "normal-resolution-8x4",
    module: "NormalMapShader",
    uniform: "resolution",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 8, height: 4, normalZ: 0.05 },
  },
  {
    id: "normal-resolution-16x8",
    module: "NormalMapShader",
    uniform: "resolution",
    values: [
      [8, 4],
      [16, 8],
    ],
    settings: { width: 16, height: 8, normalZ: 0.05 },
  },
  {
    id: "normal-height-small",
    module: "NormalMapShader",
    uniform: "height",
    values: [0.05, 0.3],
    settings: { width: 8, height: 4, normalZ: 0.05 },
  },
  {
    id: "normal-height-large",
    module: "NormalMapShader",
    uniform: "height",
    values: [0.05, 0.3],
    settings: { width: 8, height: 4, normalZ: 0.3 },
  },
  // --- TriangleBlurShader: delta, over the ramp source -------------------
  // The ramp is linear along each row's `delta`, so the rendered value at a
  // texel solves out to the tap centroid (and therefore the hash) exactly; the
  // page recovers that hash from the engine's own pixel and the oracle predicts
  // the *palette* rows from it. This makes every other term — the twenty-one
  // taps, their weights and their normalisation — checkable without a CPU
  // `rand()`.
  {
    id: "triangle-delta-none",
    module: "TriangleBlurShader",
    uniform: "delta",
    values: [
      [0, 0],
      [0.25, 0],
    ],
    settings: { delta: [0, 0] },
  },
  {
    id: "triangle-delta-quarter",
    module: "TriangleBlurShader",
    uniform: "delta",
    values: [
      [0, 0],
      [0.25, 0],
    ],
    settings: { delta: [0.25, 0] },
  },
  {
    id: "triangle-delta-diagonal",
    module: "TriangleBlurShader",
    uniform: "delta",
    values: [
      [0.125, 0],
      [0.125, -0.125],
    ],
    settings: { delta: [0.125, -0.125] },
  },
  // --- ACESFilmicToneMappingShader: exposure ------------------------------
  {
    id: "aces-exposure-half",
    module: "ACESFilmicToneMappingShader",
    uniform: "exposure",
    values: [0.5, 1],
    settings: { exposure: 0.5 },
  },
  {
    id: "aces-exposure-one",
    module: "ACESFilmicToneMappingShader",
    uniform: "exposure",
    values: [0.5, 1],
    settings: { exposure: 1 },
  },
  // --- OutputShader: toneMappingExposure ----------------------------------
  {
    id: "output-exposure-half",
    module: "OutputShader",
    uniform: "toneMappingExposure",
    values: [0.5, 1],
    settings: { exposure: 0.5 },
  },
  {
    id: "output-exposure-one",
    module: "OutputShader",
    uniform: "toneMappingExposure",
    values: [0.5, 1],
    settings: { exposure: 1 },
  },
];

/**
 * The twenty-four modules of this packet and, for the seventeen whose fourJS
 * implementation consumes scene inputs the screen-effect pipeline does not
 * expose, the closest merged fixture that exercises them and the reason a
 * per-uniform pixel row is not drawn here. The seven screen-space modules above
 * are the ones this page compares per uniform; nothing outside that set is
 * marked done by this file.
 */
export const SCENE_MODULES = [
  {
    module: "BokehShader",
    fixture: "tests/browser/fixtures/bokeh-rings-page.ts",
    reason: "tDepth and tColor depth-of-field inputs",
  },
  {
    module: "BokehShader2",
    fixture: "tests/browser/fixtures/bokeh-rings-page.ts",
    reason: "tDepth, tColor and a RINGS/SAMPLES define pair",
  },
  {
    module: "DepthLimitedBlurShader",
    fixture: "tests/browser/fixtures/bokeh-rings-page.ts",
    reason: "tDepth plus per-run kernel arrays",
  },
  {
    module: "DOFMipMapShader",
    fixture: "tests/browser/fixtures/mip-depth-of-field-page.ts",
    reason: "tDepth and a mipmapped tColor",
  },
  {
    module: "FXAAShader",
    fixture: "tests/browser/fixtures/fxaa-page.ts",
    reason: "the fourJS native FXAA diverges from r187's exact algorithm",
  },
  {
    module: "GTAOShader",
    fixture: "tests/browser/fixtures/gtao-page.ts",
    reason: "tNormal, tDepth, tNoise and camera matrices",
  },
  {
    module: "HalftoneShader",
    fixture: "tests/browser/fixtures/rgb-halftone-page.ts",
    reason: "eight-sample screen with per-channel rotated grids",
  },
  {
    module: "PoissonDenoiseShader",
    fixture: "tests/browser/fixtures/poisson-denoise-page.ts",
    reason: "tNormal, tDepth, tNoise and camera matrices",
  },
  {
    module: "SAOShader",
    fixture: "tests/browser/fixtures/gtao-page.ts",
    reason: "tDepth, tNormal and camera matrices",
  },
  {
    module: "SMAAShader",
    fixture: "tests/browser/fixtures/smaa-page.ts",
    reason: "three chained edges/weights/neighborhood stages",
  },
  {
    module: "SSAOShader",
    fixture: "tests/browser/fixtures/ambient-occlusion-page.ts",
    reason: "tNormal, tDepth, tNoise and a kernel array",
  },
  {
    module: "SSRShader",
    fixture: "tests/browser/fixtures/ssr-page.ts",
    reason: "tNormal, tDepth and camera matrices",
  },
  {
    module: "SubsurfaceScatteringShader",
    fixture: "tests/browser/fixtures/subsurface-page.ts",
    reason: "a full lit material with a thickness map, not a screen effect",
  },
  {
    module: "ToonShader",
    fixture: "tests/browser/fixtures/toon-styles-page.ts",
    reason: "authored light uniforms and a lit material",
  },
  {
    module: "VelocityShader",
    fixture: "tests/browser/fixtures/motion-vector-page.ts",
    reason: "vertex-stage model and projection matrices, not a screen effect",
  },
  {
    module: "VolumeShader",
    fixture: "tests/browser/fixtures/scalar-volume-page.ts",
    reason: "a 3D sampler, a colour map and camera rays",
  },
  {
    module: "WaterRefractionShader",
    fixture: "tests/browser/fixtures/planar-surface-page.ts",
    reason: "a refraction texture matrix and a DuDv map",
  },
];

/**
 * The source image a row draws: always the film family's palette. The blur and
 * output rows resize the *sampled* coordinate space through their uniforms
 * rather than through a second image, so one image serves every row.
 */
export function rowSource() {
  return "palette";
}
