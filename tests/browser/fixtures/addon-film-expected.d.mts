/**
 * The independent CPU oracle `addon-film-check.ts` compares against.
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

/** One sampled texel and where it sits in readback order. */
export interface Texel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}

/** One input texel's RGBA. */
export type Rgba = readonly [number, number, number, number];

/** The texels every row is sampled at, off-axis in both directions. */
export const TEXELS: readonly (readonly [string, number, number])[];

/** The half-float unit near `value`: 1/1024 of its leading bit. */
export function channelUnit(value: number): number;

/** Rec. 709 linear-light luminance, the weights r187's `luminance` prints. */
export function luminance(rgb: readonly number[]): number;

/** Texel centre of `(bx, by)` as normalized uv, bottom row first. */
export function texelUv(
  bx: number,
  by: number,
  width?: number,
  height?: number,
): [number, number];

/** One input texel, exact in a half float. */
export function sourceTexel(bx: number, by: number): Rgba;

/** The input image in readback order. */
export function sourceImage(width?: number, height?: number): Rgba[];

/** Bilinear clamp-to-edge sample of the input image at normalized `u`, `v`. */
export function sampleSource(
  u: number,
  v: number,
  width?: number,
  height?: number,
): Rgba;

/** `FilmShader`'s output for one texel at an explicit grain factor. */
export function filmExpected(args: {
  base: readonly number[];
  intensity: number;
  grayscale: boolean;
  factor: number;
}): number[];

/** The grain factor a `FilmShader` row implies, and how far the channels disagree. */
export function solveFilmGrain(
  base: readonly number[],
  pixel: readonly number[],
  intensity: number,
): { factor: number; spread: number; clamped: boolean; factors: number[] };

/** Predicts a grayscale film row from the colour row at the same time. */
export function filmGrayFromColor(colourPixel: readonly number[]): number[];

/** One `DotScreenShader` texel's intermediate terms: the pattern argument on each axis, its sines, and the ink. */
export interface DotScreenTerms {
  readonly average: number;
  readonly px: number;
  readonly py: number;
  readonly sinX: number;
  readonly sinY: number;
  readonly ink: number;
}

/** Arguments every dot-screen oracle call takes: the source colour, the uniforms, and the coordinate. */
export interface DotScreenArgs {
  readonly base: readonly number[];
  readonly center: readonly number[];
  readonly angle: number;
  readonly scale: number;
  /** Destination-normalized coordinate the shader samples at. */
  readonly uv: readonly number[];
  /** `tSize` — the source's texel size, which r187's pass writes each frame. */
  readonly size: readonly number[];
}

/** `DotScreenShader`'s terms for one texel, before the ink is assembled. */
export function dotScreenTerms(args: DotScreenArgs): DotScreenTerms;

/** `DotScreenShader`'s output for one texel, from `dotScreenTerms`. */
export function dotScreenExpected(args: DotScreenArgs): number[];

/** The GPU sine deviation these rows are compared against, measured on the WebGL2 project. */
export const SINE_DEVIATION: number;

/** The `DotScreenShader` row tolerance: half-float write unit plus the sine deviation's amplification. */
export function dotScreenTolerance(terms: DotScreenTerms): number;

/** The uniform colour the `tSize` rows paint their sources with. */
export const FLAT: readonly [number, number, number, number];

/** Nearest-sample of the 4x4 displacement map's red channel, clamped in uv. */
export function nearestRed(
  displacement: readonly number[],
  u: number,
  v: number,
): number;

/** The `DigitalGlitch` settings every row starts from. */
export const GLITCH: {
  readonly amount: number;
  readonly angle: number;
  readonly seed: number;
  readonly seedX: number;
  readonly seedY: number;
  readonly distortionX: number;
  readonly distortionY: number;
  readonly bandWidth: number;
};

/** The glitch displacement map's red channel, row-major, used by both sides. */
export const DISPLACEMENT: readonly number[];

/** `DigitalGlitch`'s coordinate displacement at one texel. */
export function glitchPosition(
  uv: readonly number[],
  displacement: readonly number[],
  settings: typeof GLITCH,
): { position: number[]; displacement: number };

/** `DigitalGlitch`'s fragment stage at one texel for an explicit snow sample. */
export function glitchExpected(args: {
  uv: readonly number[];
  displacement: readonly number[];
  settings: typeof GLITCH;
  snow?: number;
  width?: number;
  height?: number;
}): number[];

/** Recovers `DigitalGlitch`'s snow sample from two rows differing only in amount. */
export function solveGlitchSnow(
  zeroAmountPixel: readonly number[],
  amountPixel: readonly number[],
  amount: number,
): { snow: number; spread: number; samples: number[] };

/** `AfterimageShader`'s output for one texel. */
export function afterimageExpected(
  oldPixel: readonly number[],
  newPixel: readonly number[],
  damp: number,
): number[];

/** The history frame's texels. */
export function previousTexel(bx: number, by: number): Rgba;

/** The newest frame's texels. */
export function latestTexel(bx: number, by: number): Rgba;

/** The history image in readback order. */
export function previousImage(width?: number, height?: number): Rgba[];

/** The newest image in readback order. */
export function latestImage(width?: number, height?: number): Rgba[];
