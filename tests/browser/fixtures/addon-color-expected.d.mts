/**
 * The independent CPU oracle `addon-color-check.ts` compares against.
 *
 * A `.d.mts` companion gives the TypeScript side its types; both files describe
 * the same functions.
 */

/** Source width in texels. */
export const WIDTH: 8;
/** Source height in texels. */
export const HEIGHT: 4;
/** The magenta every destination is cleared to before a row is drawn. */
export const CLEAR: readonly [1, 0, 1, 1];

/** One input texel's RGBA. */
export type Rgba = readonly [number, number, number, number];

/** The texels every row is sampled at, off-axis in both directions. */
export const TEXELS: readonly (readonly [string, number, number])[];

/** The half-float unit near `value`: 1/1024 of its leading bit. */
export function channelUnit(value: number): number;

/** Texel centre of `(bx, by)` as normalized uv, bottom row first. */
export function texelUv(
  bx: number,
  by: number,
  width?: number,
  height?: number,
): [number, number];

/** Rec. 709 linear-light luminance, the weights r187's `luminance` prints. */
export function luminance(rgb: readonly number[]): number;

/** One input texel, exact in a half float. */
export function sourceTexel(bx: number, by: number): Rgba;

/** The input image in readback order. */
export function sourceImage(width?: number, height?: number): Rgba[];

/** The modules this packet compares. */
export type ColorModule =
  | "BrightnessContrastShader"
  | "HueSaturationShader"
  | "ColorCorrectionShader"
  | "ColorifyShader"
  | "ExposureShader";

/** The uniform settings one row draws with. */
export interface ColorSettings {
  readonly brightness?: number;
  readonly contrast?: number;
  readonly hue?: number;
  readonly saturation?: number;
  readonly power?: readonly number[];
  readonly multiply?: readonly number[];
  readonly add?: readonly number[];
  readonly color?: readonly number[];
  readonly exposure?: number;
}

/** One scheduled row: which module, which uniform it moves, and the settings it draws. */
export interface ColorRow {
  readonly id: string;
  readonly module: ColorModule;
  readonly uniform: string;
  /** The two or three values this row's uniform pair or triple covers. */
  readonly values: readonly unknown[];
  readonly settings: ColorSettings;
}

/** The full row schedule, imported by the fixture page and by the check. */
export const COLOR_ROWS: readonly ColorRow[];

/** `BrightnessContrastShader`'s output for one texel. */
export function brightnessContrastExpected(args: {
  base: readonly number[];
  brightness: number;
  contrast: number;
}): number[];

/** The literal r187's `HueSaturationShader` bakes for pi. */
export const R187_HUE_PI: number;

/** The measured GPU `sin`/`cos` deviation the r187 hue rows are compared against. */
export const TRIG_DEVIATION: number;

/** The saturation mix factor `HueSaturationShader` uses for `saturation`. */
export function hueMix(saturation: number): number;

/** The `HueSaturationShader` row tolerance: half-float unit plus the amplified trig deviation. */
export function hueSaturationTolerance(args: {
  base: readonly number[];
  saturation: number;
  value: number;
  trigError?: number;
}): number;

/** `HueSaturationShader`'s output for one texel. */
export function hueSaturationExpected(args: {
  base: readonly number[];
  hue: number;
  saturation: number;
  /** The pi constant to use; defaults to `Math.PI`, r187's is {@link R187_HUE_PI}. */
  pi?: number;
}): number[];

/** `ColorCorrectionShader`'s output for one texel. */
export function colorCorrectionExpected(args: {
  base: readonly number[];
  power: readonly number[];
  multiply: readonly number[];
  add: readonly number[];
}): number[];

/** `ColorifyShader`'s output for one texel. */
export function colorifyExpected(
  base: readonly number[],
  color: readonly number[],
): number[];

/** `ExposureShader`'s output for one texel. */
export function exposureExpected(
  base: readonly number[],
  exposure: number,
): number[];
