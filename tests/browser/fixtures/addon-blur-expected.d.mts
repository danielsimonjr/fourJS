/**
 * Types for the blur-family CPU oracle `addon-blur-expected.mjs`. Shared
 * image helpers and constants re-export the film family's declarations.
 */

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

/** One input texel's RGBA. */
export type Rgba = readonly [number, number, number, number];

/** A texel supplier: `(bx, by)` in readback order to RGBA. */
export type TexelAt = (bx: number, by: number) => Rgba;

/** Linear, clamp-to-edge sample of a row-major RGBA image at normalized `(u, v)`. */
export function sampleImageAt(
  at: TexelAt,
  u: number,
  v: number,
  width?: number,
  height?: number,
): number[];

/** The nine r187 Gaussian weights, in ascending tap order (tap −4 first). */
export const BLUR_WEIGHTS: number[];

/** Nearest-texel sample of a row-major RGBA image at normalized `(u, v)`. */
export function sampleImageNearestAt(
  at: TexelAt,
  u: number,
  v: number,
  width?: number,
  height?: number,
): number[];

/** A texture filter: `(at, u, v, width, height)` to an RGBA sample. */
export type ImageSampler = (
  at: TexelAt,
  u: number,
  v: number,
  width?: number,
  height?: number,
) => number[];

/** `HorizontalBlurShader` / `VerticalBlurShader`'s output for one texel. */
export function blurExpected(args: {
  uv: readonly [number, number];
  axis: "horizontal" | "vertical";
  step: number;
  at?: TexelAt;
  width?: number;
  height?: number;
  sampler?: ImageSampler;
}): number[];

/** `HorizontalTiltShiftShader` / `VerticalTiltShiftShader`'s output for one texel. */
export function tiltShiftExpected(args: {
  uv: readonly [number, number];
  axis: "horizontal" | "vertical";
  step: number;
  r: number;
  at?: TexelAt;
  width?: number;
  height?: number;
}): number[];

/** `ConvolutionShader`'s output for one texel. */
export function convolutionExpected(args: {
  uv: readonly [number, number];
  kernel: readonly number[];
  increment: readonly [number, number];
  at?: TexelAt;
  width?: number;
  height?: number;
}): number[];

/** `ConvolutionShader` kernel A: a descending 25-tap ramp, normalized. */
export const KERNEL_RAMP: number[];

/** `ConvolutionShader` kernel B: all weight on tap 6. */
export const KERNEL_DELTA: number[];

/** The row-flat structural image's texel: value depends only on `by`. */
export function rowFlatTexel(bx: number, by: number): Rgba;

/** The column-flat structural image's texel: value depends only on `bx`. */
export function columnFlatTexel(bx: number, by: number): Rgba;

/** The row-flat image in readback order. */
export function rowFlatImage(width?: number, height?: number): Rgba[];

/** The column-flat image in readback order. */
export function columnFlatImage(width?: number, height?: number): Rgba[];
