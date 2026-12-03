/**
 * Independent expected values for the r187 blur-family add-on comparisons:
 * `HorizontalBlurShader`, `VerticalBlurShader`, `HorizontalTiltShiftShader`,
 * `VerticalTiltShiftShader` and `ConvolutionShader`.
 *
 * This file imports no renderer and no fourJS package: every number here is
 * plain arithmetic over the known input image and the uniform values a row
 * names. `addon-blur-page.mjs` imports the same image, so the pixels both
 * engines are asked to produce are the ones this file describes.
 *
 * The source image, its texel addresses, the sampled texels and the clear
 * colour are the film family's (`addon-film-expected.mjs`), re-used here so
 * both comparisons read the same surfaces.
 *
 * ## Why the oracle is exact here
 *
 * Every uniform value a row sets is a dyadic rational (multiples of 1/8, 1/16
 * and one of 0.25 / 0.75), so every tap coordinate `uv ± k * h` is exactly
 * representable in a GPU's float32 and the sampler lands on texel centres or
 * exact fractional offsets with no accumulated coordinate drift. The only
 * rounding between the CPU and either engine is the weights' own float32
 * rounding and the half-float write, which the row tolerance covers.
 *
 * `ConvolutionShader`'s kernel is the one non-dyadic input: its 25 weights are
 * supplied by the row, and both engines round them the same way on upload, so
 * the oracle predicts the pixel to within the same tolerance.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the order both sides are read back: row 0 is
 * the **bottom** row, as in the film family's oracle.
 */

import { HEIGHT, WIDTH, sourceTexel } from "./addon-film-expected.mjs";

export {
  CLEAR,
  HEIGHT,
  TEXELS,
  WIDTH,
  channelUnit,
  sourceImage,
  sourceTexel,
  texelUv,
} from "./addon-film-expected.mjs";

/**
 * Linear, clamp-to-edge sample of a row-major RGBA image at normalized
 * `(u, v)` — what `texture2D(tDiffuse, p)` does with linear filtering on a
 * non-repeating texture. `at` supplies the texel values, so the same sampler
 * serves the base image and the two flat structural images.
 */
export function sampleImageAt(at, u, v, width = WIDTH, height = HEIGHT) {
  const x = u * width - 0.5,
    y = v * height - 0.5;
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const fx = x - x0,
    fy = y - y0;
  const clamped = (index, max) => Math.min(max, Math.max(0, index));
  const at2 = (bx, by) => at(clamped(bx, width - 1), clamped(by, height - 1));
  const a = at2(x0, y0),
    b = at2(x0 + 1, y0),
    c = at2(x0, y0 + 1),
    d = at2(x0 + 1, y0 + 1);
  return [0, 1, 2, 3].map(
    (channel) =>
      a[channel] * (1 - fx) * (1 - fy) +
      b[channel] * fx * (1 - fy) +
      c[channel] * (1 - fx) * fy +
      d[channel] * fx * fy,
  );
}

/** The nine r187 Gaussian weights, in ascending tap order (tap −4 first). */
export const BLUR_WEIGHTS = [
  0.051, 0.0918, 0.12245, 0.1531, 0.1633, 0.1531, 0.12245, 0.0918, 0.051,
];

function accumulate(at, uv, offsets, weights, width, height) {
  const samples = offsets.map(([du, dv]) =>
    sampleImageAt(at, uv[0] + du, uv[1] + dv, width, height),
  );
  return [0, 1, 2, 3].map((channel) =>
    samples.reduce((sum, sample, i) => sum + sample[channel] * weights[i], 0),
  );
}

/**
 * `HorizontalBlurShader` / `VerticalBlurShader`'s output for one texel: nine
 * taps spaced `step` apart along one axis only. The axis is the shader's own
 * identity, so a horizontal row whose output also moved vertically cannot
 * match this value.
 */
export function blurExpected({
  uv,
  axis,
  step,
  at = sourceTexel,
  width = WIDTH,
  height = HEIGHT,
}) {
  const offsets = [];
  for (let k = -4; k <= 4; k++)
    offsets.push(axis === "horizontal" ? [k * step, 0] : [0, k * step]);
  return accumulate(at, uv, offsets, BLUR_WEIGHTS, width, height);
}

/**
 * `HorizontalTiltShiftShader` / `VerticalTiltShiftShader`'s output for one
 * texel: the same nine taps, but the spacing is `step * abs(r - uv.y)` — the
 * blur dies out at the focus row `r`. r187 still reads the falloff from the
 * **vertical** coordinate in both shaders; only the tap axis changes.
 */
export function tiltShiftExpected({
  uv,
  axis,
  step,
  r,
  at = sourceTexel,
  width = WIDTH,
  height = HEIGHT,
}) {
  const spacing = step * Math.abs(r - uv[1]);
  const offsets = [];
  for (let k = -4; k <= 4; k++)
    offsets.push(axis === "horizontal" ? [k * spacing, 0] : [0, k * spacing]);
  return accumulate(at, uv, offsets, BLUR_WEIGHTS, width, height);
}

/**
 * `ConvolutionShader`'s output for one texel: `kernel.length` taps starting at
 * `uv - half * increment` and advancing by `increment` each tap, weighted by
 * `kernel[i]` in tap order. r187's vertex stage shifts `vUv` back by
 * `(KERNEL_SIZE_FLOAT - 1) / 2` increments and the fragment loop adds one
 * increment per tap, which is the same arithmetic.
 */
export function convolutionExpected({
  uv,
  kernel,
  increment,
  at = sourceTexel,
  width = WIDTH,
  height = HEIGHT,
}) {
  const half = (kernel.length - 1) / 2;
  const offsets = kernel.map((_, i) => [
    (i - half) * increment[0],
    (i - half) * increment[1],
  ]);
  return accumulate(at, uv, offsets, kernel, width, height);
}

/** `ConvolutionShader` kernel A: a descending 25-tap ramp, normalized. Its asymmetry is what makes `uImageIncrement`'s sign visible. */
export const KERNEL_RAMP = Array.from({ length: 25 }, (_, i) => (25 - i) / 325);

/** `ConvolutionShader` kernel B: all weight on tap 6, so the output is one texel at `uv - 6 * uImageIncrement`. */
export const KERNEL_DELTA = Array.from({ length: 25 }, (_, i) =>
  i === 6 ? 1 : 0,
);

/**
 * The row-flat structural image: value depends only on `by`, so horizontal
 * neighbours are equal and a horizontal-only blur returns the image itself.
 * A vertical blur would mix rows of different values and move every texel.
 */
export function rowFlatTexel(bx, by) {
  return [
    (((by * 3 + 2) % 13) + 2) / 16,
    (((by * 7 + 5) % 13) + 1) / 16,
    (((by * 5 + 1) % 13) + 3) / 16,
    1,
  ];
}

/**
 * The column-flat structural image: value depends only on `bx`, so vertical
 * neighbours are equal and a vertical-only blur returns the image itself.
 */
export function columnFlatTexel(bx, by) {
  return [
    (((bx * 3 + 5) % 13) + 2) / 16,
    (((bx * 7 + 2) % 13) + 1) / 16,
    (((bx * 5 + 7) % 13) + 3) / 16,
    1,
  ];
}

/** The row-flat image in readback order. */
export function rowFlatImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(rowFlatTexel(bx, by));
  return texels;
}

/** The column-flat image in readback order. */
export function columnFlatImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(columnFlatTexel(bx, by));
  return texels;
}
