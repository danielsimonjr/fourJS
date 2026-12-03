/** The independent CPU oracle `shader-eon-sh-check.ts` compares against. */

export const SIZE: number;
/** The clear colour every row draws over. */
export const CLEAR: readonly number[];
/** The EON albedo the rough rows hold. */
export const DIFFUSE: readonly number[];
export const SPECULAR_COLOR: readonly number[];
export const SPECULAR_F90: number;
export const NORMAL_VIEW: readonly number[];
export const VIEW_DIRECTION: readonly number[];
export const SH_NORMALS: {
  readonly up: readonly number[];
  readonly right: readonly number[];
  /** The only SH normal whose `z` is nonzero. */
  readonly diagonal: readonly number[];
};
/** Affine `[perU, perV, constant]` of the unnormalized light sweep. */
export const LIGHT_SWEEP: readonly (readonly number[])[];
/** The row names, in the order the fixture draws them. */
export const OPS: readonly string[];

/** The per-fragment light direction, normalized. */
export function lightDirection(u: number, v: number): number[];
/** The albedo the zero-roughness rows sweep. */
export function diffuseSweep(u: number, v: number): number[];
/** The cosine the albedo rows sweep. */
export function albedoDotNV(u: number): number;
/** The nine SH coefficients at `(u, v)`, in r187's band order. */
export function shCoefficients(u: number, v?: number): number[][];
/** r187's `BRDF_EON` at one fragment's inputs. */
export function expectedBrdfEon(
  lightDirection: readonly number[],
  diffuseColor: readonly number[],
  roughness: number,
  normalView?: readonly number[],
  viewDirection?: readonly number[],
): number[];
/** r187's `EON_DirectionalAlbedo`. */
export function expectedEonAlbedo(
  diffuseColor: readonly number[],
  roughness: number,
  dotNV: number,
): number[];
/** r187's `getShIrradianceAt`. */
export function expectedIrradiance(
  normal: readonly number[],
  coefficients: readonly (readonly number[])[],
): number[];
/** The `(scale, bias)` pair `EnvironmentBRDF` reads. */
export function dfgPair(
  halves: ArrayLike<number>,
  roughness: number,
  dotNV: number,
): number[];
/** `EnvironmentBRDF` — `specularColor * fab.x + specularF90 * fab.y`. */
export function expectedEnvironmentBrdf(
  halves: ArrayLike<number>,
  roughness: number,
  dotNV: number,
  specularColor?: readonly number[],
  specularF90?: number,
): number[];
/** The value a helper that drops the `specularF90 * fab.y` term would write. */
export function expectedEnvironmentBrdfScaleOnly(
  halves: ArrayLike<number>,
  roughness: number,
  dotNV: number,
): number[];
/**
 * The same SH row with two band coefficients exchanged: `up` and `right`
 * separate the `y` band (1) from the `x` band (3); `diagonal`, whose linear
 * bands share one basis factor, separates the `y` band (1) from the `z²`
 * band (6).
 */
export function expectedRowWithSwappedShBands(
  op: string,
  u: number,
  v: number,
  first?: number,
  second?: number,
): number[];
/** One row's RGBA value at `(u, v)`. */
export function expectedRow(
  op: string,
  u: number,
  v: number,
  halves: ArrayLike<number>,
): number[];
