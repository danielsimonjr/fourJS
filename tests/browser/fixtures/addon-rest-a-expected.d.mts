/**
 * Types for the screen-space CPU oracle `addon-rest-a-expected.mjs`. Shared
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

/** The GPU trig deviation the colour family measured, reused for the shift. */
export const TRIG_DEVIATION: number;

/** The measured GPU `atan2` deviation the kaleido rows carry. */
export const KALEIDO_DEVIATION: number;

/** The bright flat texel the `BleachBypassShader` rows draw. */
export function bleachTexel(bx: number, by: number): Rgba;

/** The `BleachBypassShader` source image in readback order. */
export function bleachImage(): Rgba[];

/** The blend rows' second input: the palette texel's channels rotated. */
export function blendPairTexel(bx: number, by: number): Rgba;

/** `BleachBypassShader`'s output for one base texel and opacity. */
export function bleachExpected(base: Rgba, opacity: number): number[];

/** `BlendShader`'s output for two base texels, a mix ratio and an opacity. */
export function blendExpected(
  a: Rgba,
  b: Rgba,
  mixRatio: number,
  opacity: number,
): number[];

/** `CopyShader`'s output for one base texel and opacity. */
export function copyExpected(base: Rgba, opacity: number): number[];

/** `KaleidoShader`'s output for one texel, a wedge count and an angle. */
export function kaleidoExpected(
  bx: number,
  by: number,
  sides: number,
  angle: number,
): number[];

/** The sampled texel's distance from the image centre. */
export function kaleidoRadius(bx: number, by: number): number;

/** The `KaleidoShader` row tolerance for one value at one radius. */
export function kaleidoTolerance(args: {
  value: number;
  radius: number;
}): number;

/** `LuminosityHighPassShader`'s output for one base texel and settings. */
export function highPassExpected(
  base: Rgba,
  threshold: number,
  smoothWidth: number,
  fallback: readonly number[],
): number[];

/** `MirrorShader`'s output for one texel and one side index. */
export function mirrorExpected(bx: number, by: number, side: number): number[];

/** `RGBShiftShader`'s output for one texel, a shift distance and an angle. */
export function rgbShiftExpected(
  bx: number,
  by: number,
  amount: number,
  angle: number,
): number[];

/** The `RGBShiftShader` row tolerance for one value at one shift distance. */
export function rgbShiftTolerance(args: {
  value: number;
  amount: number;
}): number;

/** `SepiaShader`'s output for one base texel and amount. */
export function sepiaExpected(base: Rgba, amount: number): number[];

/** `UnpackDepthRGBAShader`'s forward-depth output for one base texel and opacity. */
export function depthVisualizationExpected(
  base: Rgba,
  opacity: number,
): number[];

/** `VignetteShader`'s output for one texel, an offset and a darkness. */
export function vignetteExpected(
  bx: number,
  by: number,
  base: Rgba,
  offset: number,
  darkness: number,
): number[];

/** The modules this packet compares. */
export type RestAModule =
  | "BleachBypassShader"
  | "BlendShader"
  | "CopyShader"
  | "KaleidoShader"
  | "LuminosityHighPassShader"
  | "MirrorShader"
  | "RGBShiftShader"
  | "SepiaShader"
  | "UnpackDepthRGBAShader"
  | "VignetteShader";

/** The uniform settings one row draws with. */
export interface RestASettings {
  readonly opacity?: number;
  readonly sides?: number;
  readonly angle?: number;
  readonly threshold?: number;
  readonly width?: number;
  readonly fallback?: readonly number[];
  readonly side?: number;
  readonly amount?: number;
  readonly offset?: number;
  readonly darkness?: number;
  readonly progress?: number;
}

/** One scheduled row: which module, which uniform it moves, and the settings it draws. */
export interface RestARow {
  readonly id: string;
  readonly module: RestAModule;
  readonly uniform: string;
  /** The two values this row's uniform pair covers. */
  readonly values: readonly unknown[];
  readonly settings: RestASettings;
}

/** The full row schedule the page draws and the check asserts. */
export const REST_A_ROWS: readonly RestARow[];

/** The source image a row draws: the palette, or the bright flat bleach source. */
export function rowSource(row: RestARow): "flat" | "palette";
