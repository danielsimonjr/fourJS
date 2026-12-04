/**
 * Types for the remaining-add-on CPU oracle `addon-rest-b-expected.mjs`.
 *
 * Shared image helpers and constants re-export the film family's declarations;
 * the linear/nearest samplers come from the blur family's.
 */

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
} from "./addon-film-expected.mjs";

/** One input texel's RGBA. */
export type Rgba = readonly [number, number, number, number];

/** One row's drawn settings, keyed by module. */
export interface RestBSettings {
  readonly width: number;
  readonly height: number;
  readonly distance: number;
  readonly wave: number;
  readonly normalZ: number;
  readonly delta: readonly [number, number];
  readonly exposure: number;
}

/** One row in the fixture's schedule. */
export interface RestBRow {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: unknown;
  readonly settings: RestBSettings;
}

/** One scene-simulation module this page does not draw. */
export interface SceneModule {
  readonly module: string;
  readonly fixture: string;
  readonly reason: string;
}

/** The half-float write-unit tolerance of one value. */
export function tolerance(value: number): number;

/** The seven off-centre directions `FocusShader` samples at. */
export const FOCUS_OFFSETS: ReadonlyArray<readonly [number, number]>;

/** `FocusShader`'s output for one texel. */
export function focusExpected(
  bx: number,
  by: number,
  settings: {
    readonly width: number;
    readonly height: number;
    readonly sampleDistance: number;
    readonly waveFactor: number;
  },
): number[];

/** `FreiChenShader`'s output for one texel. */
export function freiChenExpected(
  bx: number,
  by: number,
  settings: { readonly width: number; readonly height: number },
): number[];

/** `SobelOperatorShader`'s output for one texel. */
export function sobelExpected(
  bx: number,
  by: number,
  settings: { readonly width: number; readonly height: number },
): number[];

/** `NormalMapShader`'s output for one texel. */
export function normalMapExpected(
  bx: number,
  by: number,
  settings: {
    readonly width: number;
    readonly height: number;
    readonly normalZ: number;
  },
): number[];

/** The twenty-one tap fractions for one texel's shader offset. */
export function triangleFractions(offset: number): number[];

/** `TriangleBlurShader`'s output for one texel from an explicit tap offset. */
export function triangleBlurExpected(
  bx: number,
  by: number,
  settings: {
    readonly delta: readonly [number, number];
    readonly offset: number;
    readonly width?: number;
    readonly height?: number;
  },
): number[];

/** The triangular kernel's weight centroid for a tap offset. */
export function triangleNormalisedPosition(offset: number): number;

/** The sum of the twenty-one tap weights — the shader's normaliser. */
export function triangleWeightSum(offset: number): number;

/** The best-fit tap offset and its per-channel residual for one rendered pixel. */
export function fitTriangleOffset(
  observed: readonly number[],
  bx: number,
  by: number,
  delta: readonly [number, number],
): {
  readonly offset: number;
  readonly residual: number;
  readonly prediction: number[];
};

/** The fourJS-encoded ACES output. */
export function acesFilmicEncodedExpected(
  base: Rgba,
  exposure: number,
): number[];

/** r187 `sRGBTransferOETF` with its literal `0.41666` exponent. */
export function outputSrgbEncode(value: number): number;

/** The fourJS `linearToSrgb` curve with a `1 / 2.4` exponent. */
export function fourSrgbEncode(value: number): number;

/** The measured worst r187/fourJS sRGB exponent difference. */
export const SRGB_EXPONENT_DEVIATION: number;

/** `ACESFilmicToneMappingShader`'s output for one base texel. */
export function acesFilmicExpected(base: Rgba, exposure: number): number[];

/** `OutputShader`'s output for one base texel with `LINEAR_TONE_MAPPING`. */
export function outputShaderExpected(base: Rgba, exposure: number): number[];

/** The `OutputShader` row tolerance. */
export function outputShaderTolerance(value: number): number;

/** The row schedule both sides draw. */
export const REST_B_ROWS: readonly RestBRow[];

/** The seventeen scene-simulation modules this page does not draw. */
export const SCENE_MODULES: readonly SceneModule[];

/** The source image a row draws. */
export function rowSource(): string;
