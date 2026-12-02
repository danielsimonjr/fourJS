/** The independent CPU oracle `shader-ltc-check.ts` compares against. */

export const SIZE: number;
/** The clear colour every row draws over. */
export const CLEAR: readonly number[];
/** The offset added where the back-face gate rejects the fragment. */
export const ESCAPE: readonly number[];
export const CORNERS: readonly (readonly number[])[];
export const CORNERS_CLOCKWISE: readonly (readonly number[])[];
export const M_INV: readonly number[];
export const UV_DOT_NV: number;

/** The shading point for fragment `(u, v)`. */
export function shadingPoint(u: number, v: number): number[];
/** `lightNormal · (P - p0) >= 0`. */
export function litSide(
  corners: readonly (readonly number[])[],
  point: readonly number[],
): boolean;
/** r187's `LTC_Uv` at one roughness and `dot(N, V)`. */
export function expectedLtcUv(roughness: number, dotNV: number): number[];
/** r187's `LTC_Evaluate` scalar value. */
export function expectedLtcEvaluate(
  point: readonly number[],
  corners?: readonly (readonly number[])[],
): number;
/** r187's `LTC_Evaluate_Volume` scalar value. */
export function expectedLtcEvaluateVolume(
  point: readonly number[],
  corners?: readonly (readonly number[])[],
): number;
/** One row's RGBA value at `(u, v)`. */
export function expectedRow(op: string, u: number, v: number): number[];
