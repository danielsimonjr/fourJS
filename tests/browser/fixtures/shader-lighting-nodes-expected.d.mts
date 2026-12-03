/** The independent CPU oracle `shader-lighting-nodes-check.ts` compares against. */

/** One authored point light's r187 parameters. */
export interface OracleLight {
  readonly position: readonly number[];
  readonly color: readonly number[];
  readonly threeIntensity: number;
  readonly range: number;
  readonly decay: number;
}

/** The sampled row shape the oracle evaluates. */
export interface OracleRow {
  readonly lights: readonly OracleLight[];
  readonly materialLightings?: boolean;
  readonly backdrop?: boolean;
  /** A constant backdrop instead of the viewport sweep. */
  readonly flatBackdrop?: boolean;
  /** An explicit constant alpha. `null` is the replace form. */
  readonly backdropAlpha?: number | null;
  /** An explicit ambient-occlusion term, replacing the `u` sweep. */
  readonly ao?: number;
  /** Drop the AO contribution entirely. */
  readonly hasAO?: boolean;
  /** Drop the irradiance contribution entirely. */
  readonly hasIrradiance?: boolean;
}

export const TARGET_SIZE: number;
export const SAMPLE_PIXEL_Y: number;
export const SAMPLE_PIXEL_XS: readonly number[];
export const LIGHT_A: OracleLight;
export const LIGHT_B: OracleLight;
/** A decay-0 point light: no inverse-square term at all. */
export const LIGHT_C_DECAY0: OracleLight;
/** A point light whose range is far below its distance from every sample. */
export const LIGHT_D_PAST_CUTOFF: OracleLight;
/** The three-light array the order row renders. */
export const ORDER_LIGHTS: readonly OracleLight[];
export const IRRADIANCE: readonly number[];
export const BACKDROP_LOW: readonly number[];
export const BACKDROP_HIGH: readonly number[];
/** The challenger rows' constant backdrop. */
export const FLAT_BACKDROP: readonly number[];

/** The quad's u coordinate at a pixel center. */
export function pixelU(pixelX: number): number;
/** The quad's world position at a pixel center. */
export function pixelWorld(pixelX: number): number[];
/** The fixture probe model's RGBA value at one pixel center. */
export function expectedLightingPixel(pixelX: number, row: OracleRow): number[];
