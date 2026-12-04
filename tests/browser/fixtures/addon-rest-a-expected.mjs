/**
 * Independent expected values for the r187 screen-space add-on comparisons
 * (#1409d-a): `BleachBypassShader`, `BlendShader`, `CopyShader`,
 * `KaleidoShader`, `LuminosityHighPassShader`, `MirrorShader`,
 * `RGBShiftShader`, `SepiaShader`, `UnpackDepthRGBAShader` and
 * `VignetteShader`.
 *
 * This file imports no renderer and no fourJS package: every number is plain
 * arithmetic over the known input image and the uniform values a row names.
 * `addon-rest-a-page.mjs` imports the same image and the same row schedule, so
 * the pixels both engines are asked to produce are the ones this file
 * describes.
 *
 * The source image, its texel addresses, the sampled texels and the clear
 * colour are the film family's (`addon-film-expected.mjs`), re-used here so
 * every add-on family reads the same surfaces.
 *
 * ## Why the oracle is exact here
 *
 * Every one of these modules is a closed-form function of one sampled texel
 * (or, for `RGBShiftShader`, three neighbouring texels, and for
 * `KaleidoShader`, one folded coordinate): no hash, no texture jitter and no
 * free sample. The rows pick dyadic uniform values — texel offsets of one and
 * two texels for the shift, quarter turns for the fold — so the sampled
 * coordinates stay exactly representable and the oracle predicts each pixel
 * from the shader's own arithmetic.
 *
 * `KaleidoShader` still evaluates `atan`, `cos` and `sin` **on the GPU** (in
 * r187's fragment source and in fourJS's graph alike), so its rows carry a
 * measured angular deviation term — the same structural treatment the colour
 * family's hue rows use — and `RGBShiftShader`'s offset direction consumes
 * GPU `cos`/`sin`, whose measured worst case against this oracle was
 * `5.6e-17`. The remaining eight modules are held to the half-float write
 * unit alone.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the order both sides are read back: row 0 is
 * the **bottom** row, as in the film family's oracle.
 */

import {
  channelUnit,
  HEIGHT,
  WIDTH,
  luminance,
  sourceTexel,
  texelUv,
} from "./addon-film-expected.mjs";
import { sampleImageAt } from "./addon-blur-expected.mjs";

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

/** The palette image sampled with linear filtering and clamp-to-edge. */
const atSource = (bx, by) => sourceTexel(bx, by);

/**
 * The GPU trig deviation the colour family measured on this VM's software
 * GPUs (the next power of two above the 1.16e-4 worst case over `u` in
 * `(0, pi)` on Chromium/SwiftShader). `RGBShiftShader`'s offset direction
 * consumes GPU `cos`/`sin` values; its rows' measured worst case against the
 * oracle was `5.6e-17`, far inside the term.
 */
export const TRIG_DEVIATION = 2 ** -13;

/**
 * The angular-equivalent deviation of a GPU kaleidoscope fold against the
 * CPU's, measured on this suite's rows: the largest
 * `|engine pixel - oracle pixel| / (2.5 * radius)` over every
 * `KaleidoShader` row, texel and channel on both projects was `6.0e-4`, and
 * this is the next power of two above it. `kaleidoTolerance` amplifies it by
 * exactly the radius and the source gradient — never by the row's peak.
 */
export const KALEIDO_DEVIATION = 2 ** -10;

/**
 * The brightest-permitted colour the `BleachBypassShader` rows draw: flat
 * across every texel at the film family's `FLAT` rgb, so the shader's
 * luminance (`0.464`) sits **above** the `0.45` pivot and the overlay mix
 * leaves its zero-`L` shadow branch. The alpha channel keeps the input
 * image's four-value pattern, so one row still varies across texels through
 * `A2 = opacity * alpha`.
 */
export function bleachTexel(bx, by) {
  const i = by * WIDTH + bx;
  return [0.625, 0.375, 0.875, [0.5, 0.75, 1, 0.25][i % 4]];
}

/** The `BleachBypassShader` source image in readback order. */
export function bleachImage() {
  const texels = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) texels.push(bleachTexel(bx, by));
  return texels;
}

/**
 * The `BlendShader` rows' second input: the palette texel's channels rotated
 * one slot, alpha kept. A rotation keeps every value an exact dyadic, never
 * equals the first input, and keeps a half-and-half blend texel-dependent —
 * an inverted input would collapse the half-blend to flat grey.
 */
export function blendPairTexel(bx, by) {
  const base = sourceTexel(bx, by);
  return [base[1], base[2], base[0], base[3]];
}

/** `BleachBypassShader`'s output: the Nvidia overlay mixed by `opacity * alpha`. */
export function bleachExpected(base, opacity) {
  const lum = luminance(base);
  const L = Math.min(1, Math.max(0, 10 * (lum - 0.45)));
  const overlay = [0, 1, 2].map((i) => {
    const shadow = 2 * base[i] * lum;
    const highlight = 1 - 2 * (1 - lum) * (1 - base[i]);
    return shadow * (1 - L) + highlight * L;
  });
  const A2 = opacity * base[3];
  return [
    A2 * overlay[0] + (1 - A2) * base[0],
    A2 * overlay[1] + (1 - A2) * base[1],
    A2 * overlay[2] + (1 - A2) * base[2],
    base[3],
  ];
}

/**
 * `BlendShader`'s output: the two inputs interpolated by `mixRatio`, then all
 * four channels scaled by `opacity`.
 */
export function blendExpected(a, b, mixRatio, opacity) {
  return [0, 1, 2, 3].map(
    (i) => opacity * (a[i] * (1 - mixRatio) + b[i] * mixRatio),
  );
}

/** `CopyShader`'s output: all four source channels scaled by `opacity`. */
export function copyExpected(base, opacity) {
  return base.map((channel) => channel * opacity);
}

/**
 * `KaleidoShader`'s output: polar coordinates folded into `sides` reflected
 * wedges of width `2 * 3.1416 / sides`, then one linear sample of the palette
 * image at the folded direction. The fold constants are the shader's own
 * literal `3.1416`, not `Math.PI`.
 */
export function kaleidoExpected(bx, by, sides, angle) {
  const [u, v] = texelUv(bx, by);
  const px = u - 0.5,
    py = v - 0.5;
  const radius = Math.hypot(px, py);
  const sector = (2 * 3.1416) / sides;
  const raw = Math.atan2(py, px) + angle;
  const folded = Math.abs(raw - sector * Math.floor(raw / sector) - sector / 2);
  const sx = 0.5 + radius * Math.cos(folded),
    sy = 0.5 + radius * Math.sin(folded);
  return sampleImageAt(atSource, sx, sy);
}

/** The sampled texel's distance from the image centre, the fold's lever arm. */
export function kaleidoRadius(bx, by) {
  const [u, v] = texelUv(bx, by);
  return Math.hypot(u - 0.5, v - 0.5);
}

/**
 * The `KaleidoShader` row tolerance: the half-float write unit of the row's
 * own value, plus the sampled position's amplification of the GPU angular
 * deviation. Adjacent palette texels differ by at most `5/16` over a `1/8`
 * texel step — a source gradient of `2.5` per uv unit — so a radius `r` and
 * the measured angular deviation {@link KALEIDO_DEVIATION} move the sampled
 * value by at most `2.5 * r * KALEIDO_DEVIATION`.
 */
export function kaleidoTolerance({ value, radius }) {
  return (
    channelUnit(value) * (1 + Math.abs(value)) +
    2.5 * radius * KALEIDO_DEVIATION
  );
}

/**
 * `LuminosityHighPassShader`'s output: the Rec. 709 luminance put through
 * `smoothstep(threshold, threshold + smoothWidth, v)`, then the fallback RGBA
 * mixed into the texel by that weight.
 */
export function highPassExpected(base, threshold, smoothWidth, fallback) {
  const v = luminance(base);
  const t = Math.min(1, Math.max(0, (v - threshold) / smoothWidth));
  const alpha = t * t * (3 - 2 * t);
  return [0, 1, 2, 3].map((i) => fallback[i] * (1 - alpha) + base[i] * alpha);
}

/**
 * `MirrorShader`'s output: the texel sampled at its own coordinate with the
 * half across the centre line replaced by its mirror. Every mapped coordinate
 * is a dyadic texel centre, so the sample is exact.
 */
export function mirrorExpected(bx, by, side) {
  const [u, v] = texelUv(bx, by);
  let sx = u,
    sy = v;
  if (side === 0) sx = u > 0.5 ? 1 - u : u;
  else if (side === 1) sx = u < 0.5 ? 1 - u : u;
  else if (side === 2) sy = v < 0.5 ? 1 - v : v;
  else if (side === 3) sy = v > 0.5 ? 1 - v : v;
  return sampleImageAt(atSource, sx, sy);
}

/**
 * `RGBShiftShader`'s output: red sampled one offset up-screen and blue one
 * offset down-screen, green and alpha from the centre. The offset direction
 * is `amount * (cos(angle), sin(angle))`.
 */
export function rgbShiftExpected(bx, by, amount, angle) {
  const [u, v] = texelUv(bx, by);
  const dx = amount * Math.cos(angle),
    dy = amount * Math.sin(angle);
  const centre = sampleImageAt(atSource, u, v);
  return [
    sampleImageAt(atSource, u + dx, v + dy)[0],
    centre[1],
    sampleImageAt(atSource, u - dx, v - dy)[2],
    centre[3],
  ];
}

/**
 * The `RGBShiftShader` row tolerance: the half-float write unit of the row's
 * own value, plus the sampled position's amplification of the GPU `cos`/`sin`
 * deviation — the same `2.5`-per-uv-unit source gradient as the fold above,
 * moved by `amount * TRIG_DEVIATION` per axis on both shift directions.
 */
export function rgbShiftTolerance({ value, amount }) {
  return (
    channelUnit(value) * (1 + Math.abs(value)) +
    2.5 * amount * 2 * TRIG_DEVIATION
  );
}

/**
 * `SepiaShader`'s output: each channel interpolated from its input to its
 * sepia-matrix dot by `amount`, then clamped below one. The rows' r187
 * fragment expands the matrix as `1 - k * amount` diagonals and `k * amount`
 * off-diagonals, which is this mix algebraically.
 */
export function sepiaExpected(base, amount) {
  const rgb = [base[0], base[1], base[2]];
  const toned = [
    rgb[0] * 0.393 + rgb[1] * 0.769 + rgb[2] * 0.189,
    rgb[0] * 0.349 + rgb[1] * 0.686 + rgb[2] * 0.168,
    rgb[0] * 0.272 + rgb[1] * 0.534 + rgb[2] * 0.131,
  ];
  return [
    Math.min(1, rgb[0] * (1 - amount) + toned[0] * amount),
    Math.min(1, rgb[1] * (1 - amount) + toned[1] * amount),
    Math.min(1, rgb[2] * (1 - amount) + toned[2] * amount),
    base[3],
  ];
}

/**
 * `UnpackDepthRGBAShader`'s output in its forward-depth form: the sampled
 * red shown as one minus depth in all three channels, the `opacity` uniform
 * written to alpha directly.
 */
export function depthVisualizationExpected(base, opacity) {
  const shade = 1 - base[0];
  return [shade, shade, shade, opacity];
}

/** `VignetteShader`'s output: RGB mixed toward `1 - darkness` by squared centre distance, alpha kept. */
export function vignetteExpected(bx, by, base, offset, darkness) {
  const [u, v] = texelUv(bx, by);
  const dx = (u - 0.5) * offset,
    dy = (v - 0.5) * offset;
  const d = dx * dx + dy * dy;
  const shade = 1 - darkness;
  return [
    base[0] * (1 - d) + shade * d,
    base[1] * (1 - d) + shade * d,
    base[2] * (1 - d) + shade * d,
    base[3],
  ];
}

/**
 * The uniform values every row runs with, in the colour family's shape:
 * `values` is the pair a row belongs to (descriptive only) and `settings` is
 * what both engines are asked to draw. Baselines for the uniforms a row is
 * not varying stay non-flat, and no row's output is the identity of its
 * source unless the identity is the point.
 */
export const REST_A_ROWS = [
  // --- BleachBypassShader: opacity (over the bright flat source) ---------
  {
    id: "bleach-opacity-half",
    module: "BleachBypassShader",
    uniform: "opacity",
    values: [0.5, 1],
    settings: { opacity: 0.5 },
  },
  {
    id: "bleach-opacity-one",
    module: "BleachBypassShader",
    uniform: "opacity",
    values: [0.5, 1],
    settings: { opacity: 1 },
  },
  // --- KaleidoShader: sides, angle ---------------------------------------
  {
    id: "kaleido-sides-three",
    module: "KaleidoShader",
    uniform: "sides",
    values: [3, 6],
    settings: { sides: 3, angle: 0 },
  },
  {
    id: "kaleido-sides-six",
    module: "KaleidoShader",
    uniform: "sides",
    values: [3, 6],
    settings: { sides: 6, angle: 0 },
  },
  {
    id: "kaleido-angle-eighth",
    module: "KaleidoShader",
    uniform: "angle",
    values: [Math.PI / 4, -Math.PI / 4],
    settings: { sides: 6, angle: Math.PI / 4 },
  },
  {
    id: "kaleido-angle-negative-eighth",
    module: "KaleidoShader",
    uniform: "angle",
    values: [Math.PI / 4, -Math.PI / 4],
    settings: { sides: 6, angle: -Math.PI / 4 },
  },
  // --- LuminosityHighPassShader: threshold, smoothWidth, fallback --------
  {
    id: "highpass-threshold-low",
    module: "LuminosityHighPassShader",
    uniform: "luminosityThreshold",
    values: [0.3, 0.45],
    settings: {
      threshold: 0.3,
      width: 0.25,
      fallback: [0, 0, 0, 0],
    },
  },
  {
    id: "highpass-threshold-high",
    module: "LuminosityHighPassShader",
    uniform: "luminosityThreshold",
    values: [0.3, 0.45],
    settings: {
      threshold: 0.45,
      width: 0.25,
      fallback: [0, 0, 0, 0],
    },
  },
  {
    id: "highpass-width-narrow",
    module: "LuminosityHighPassShader",
    uniform: "smoothWidth",
    values: [0.125, 0.5],
    settings: {
      threshold: 0.3,
      width: 0.125,
      fallback: [0, 0, 0, 0],
    },
  },
  {
    id: "highpass-width-wide",
    module: "LuminosityHighPassShader",
    uniform: "smoothWidth",
    values: [0.125, 0.5],
    settings: {
      threshold: 0.3,
      width: 0.5,
      fallback: [0, 0, 0, 0],
    },
  },
  {
    id: "highpass-fallback-black",
    module: "LuminosityHighPassShader",
    uniform: "defaultColor",
    values: [
      [0, 0, 0],
      [0.25, 0.5, 1],
    ],
    settings: {
      threshold: 0.45,
      width: 0.25,
      fallback: [0, 0, 0, 0.5],
    },
  },
  {
    id: "highpass-fallback-sky",
    module: "LuminosityHighPassShader",
    uniform: "defaultColor",
    values: [
      [0, 0, 0],
      [0.25, 0.5, 1],
    ],
    settings: {
      threshold: 0.45,
      width: 0.25,
      fallback: [0.25, 0.5, 1, 0.5],
    },
  },
  {
    id: "highpass-fallback-opacity-zero",
    module: "LuminosityHighPassShader",
    uniform: "defaultOpacity",
    values: [0, 0.75],
    settings: {
      threshold: 0.45,
      width: 0.25,
      fallback: [0, 0, 0, 0],
    },
  },
  {
    id: "highpass-fallback-opacity-threequarters",
    module: "LuminosityHighPassShader",
    uniform: "defaultOpacity",
    values: [0, 0.75],
    settings: {
      threshold: 0.45,
      width: 0.25,
      fallback: [0, 0, 0, 0.75],
    },
  },
  // --- MirrorShader: side -------------------------------------------------
  {
    id: "mirror-left",
    module: "MirrorShader",
    uniform: "side",
    values: [0, 1],
    settings: { side: 0 },
  },
  {
    id: "mirror-right",
    module: "MirrorShader",
    uniform: "side",
    values: [0, 1],
    settings: { side: 1 },
  },
  {
    id: "mirror-top",
    module: "MirrorShader",
    uniform: "side",
    values: [2, 3],
    settings: { side: 2 },
  },
  {
    id: "mirror-bottom",
    module: "MirrorShader",
    uniform: "side",
    values: [2, 3],
    settings: { side: 3 },
  },
  // --- RGBShiftShader: amount, angle --------------------------------------
  {
    id: "rgbshift-amount-eighth",
    module: "RGBShiftShader",
    uniform: "amount",
    values: [0.125, 0.25],
    settings: { amount: 0.125, angle: 0 },
  },
  {
    id: "rgbshift-amount-quarter",
    module: "RGBShiftShader",
    uniform: "amount",
    values: [0.125, 0.25],
    settings: { amount: 0.25, angle: 0 },
  },
  {
    id: "rgbshift-angle-zero",
    module: "RGBShiftShader",
    uniform: "angle",
    values: [0, Math.PI / 2],
    settings: { amount: 0.125, angle: 0 },
  },
  {
    id: "rgbshift-angle-quarter-turn",
    module: "RGBShiftShader",
    uniform: "angle",
    values: [0, Math.PI / 2],
    settings: { amount: 0.125, angle: Math.PI / 2 },
  },
  // --- SepiaShader: amount -------------------------------------------------
  {
    id: "sepia-quarter",
    module: "SepiaShader",
    uniform: "amount",
    values: [0.25, 1],
    settings: { amount: 0.25 },
  },
  {
    id: "sepia-full",
    module: "SepiaShader",
    uniform: "amount",
    values: [0.25, 1],
    settings: { amount: 1 },
  },
  // --- VignetteShader: offset, darkness ------------------------------------
  {
    id: "vignette-offset-one",
    module: "VignetteShader",
    uniform: "offset",
    values: [1, 2],
    settings: { offset: 1, darkness: 0.25 },
  },
  {
    id: "vignette-offset-two",
    module: "VignetteShader",
    uniform: "offset",
    values: [1, 2],
    settings: { offset: 2, darkness: 0.25 },
  },
  {
    id: "vignette-darkness-quarter",
    module: "VignetteShader",
    uniform: "darkness",
    values: [0.25, 1],
    settings: { offset: 2, darkness: 0.25 },
  },
  {
    id: "vignette-darkness-full",
    module: "VignetteShader",
    uniform: "darkness",
    values: [0.25, 1],
    settings: { offset: 2, darkness: 1 },
  },
  // --- CopyShader: opacity -------------------------------------------------
  {
    id: "copy-quarter",
    module: "CopyShader",
    uniform: "opacity",
    values: [0.25, 0.75],
    settings: { opacity: 0.25 },
  },
  {
    id: "copy-threequarters",
    module: "CopyShader",
    uniform: "opacity",
    values: [0.25, 0.75],
    settings: { opacity: 0.75 },
  },
  // --- BlendShader: mixRatio, opacity --------------------------------------
  {
    id: "blend-progress-quarter",
    module: "BlendShader",
    uniform: "mixRatio",
    values: [0.25, 0.75],
    settings: { progress: 0.25, opacity: 0.75 },
  },
  {
    id: "blend-progress-threequarters",
    module: "BlendShader",
    uniform: "mixRatio",
    values: [0.25, 0.75],
    settings: { progress: 0.75, opacity: 0.75 },
  },
  {
    id: "blend-opacity-half",
    module: "BlendShader",
    uniform: "opacity",
    values: [0.5, 1],
    settings: { progress: 0.5, opacity: 0.5 },
  },
  {
    id: "blend-opacity-one",
    module: "BlendShader",
    uniform: "opacity",
    values: [0.5, 1],
    settings: { progress: 0.5, opacity: 1 },
  },
  // --- UnpackDepthRGBAShader: opacity --------------------------------------
  {
    id: "depthvis-opacity-quarter",
    module: "UnpackDepthRGBAShader",
    uniform: "opacity",
    values: [0.25, 0.75],
    settings: { opacity: 0.25 },
  },
  {
    id: "depthvis-opacity-threequarters",
    module: "UnpackDepthRGBAShader",
    uniform: "opacity",
    values: [0.25, 0.75],
    settings: { opacity: 0.75 },
  },
];

/** The source image a row draws: the palette, or the bright flat bleach source. */
export function rowSource(row) {
  return row.module === "BleachBypassShader" ? "flat" : "palette";
}
