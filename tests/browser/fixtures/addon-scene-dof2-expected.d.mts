/**
 * Types for the `BokehShader2` / `DOFMipMapShader` CPU oracle
 * (`addon-scene-dof2-expected.mjs`) of the #1409e-2 scene-input packet.
 */

/** One row's lens (or mip) settings. Extra `precision` selects a depth read. */
export interface Dof2Settings {
  readonly focalDepth?: number;
  readonly fstop?: number;
  readonly focalLength?: number;
  readonly coc?: number;
  readonly focus?: number;
  readonly maxblur?: number;
  /** `"24-bit"` predicts the fourJS depth attachment; omit for r187's half float. */
  readonly precision?: "24-bit";
}

/** One scheduled row: the uniform it moves and the settings it draws with. */
export interface Dof2Row {
  readonly id: string;
  readonly module: "BokehShader2" | "DOFMipMapShader";
  readonly uniform: string;
  readonly values: readonly number[];
  readonly settings: Dof2Settings;
}

/** One sampled texel: its name and its address in the harness oracle's order. */
export interface Dof2Texel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}

export const SIZE: number;
export const CLEAR: readonly [number, number, number, number];
export const NEAR: number;
export const FAR: number;
export const FIELD_OF_VIEW: number;
export const SPHERE_CENTER: readonly [number, number, number];
export const SPHERE_RADIUS: number;
export const BOKEH2_DITHERING: number;
export const BOKEH2_NOISE_TEXEL: readonly [number, number, number, number];
export const BOKEH2_NOISE_BYTES: Uint8Array;
export const BOKEH2_NOISE_UNIFORM: boolean;
export const BOKEH2_RINGS: number;
export const BOKEH2_SAMPLES: number;
export const BOKEH2_FOCAL_LENGTH: number;
export const BOKEH2_COC: number;
export const BOKEH2_THRESHOLD: number;
export const BOKEH2_GAIN: number;
export const BOKEH2_BIAS: number;
export const BOKEH2_FRINGE: number;
export const BOKEH2_ORACLE_EXCEPTION: {
  readonly bx: number;
  readonly by: number;
  readonly rendered: readonly number[];
};
export const MIP_LEVELS: number;
export const MIP_FILTER_LEVEL_DEVIATION: number;
export const COLOR_UNIT: number;
export const ROW_CLEAR: readonly [number, number, number, number];
export const TEXELS: readonly Dof2Texel[];
export const BOKEH2_ROWS: readonly Dof2Row[];
export const DOF_ROWS: readonly Dof2Row[];
/** The challenger rows whose gather crosses a silhouette. */
export const BOKEH2_STRADDLE_IDS: readonly string[];

export function halfRound(value: number): number;
export function toHalfBits(value: number): number;
export function fromHalfBits(bits: number): number;
export function depthAt(bx: number, by: number): number;
export function depth24At(bx: number, by: number): number;
export function imageTexel(bx: number, by: number): readonly number[];
export function sampleImage(x: number, y: number): number[];
export function bilinearFootprint(x: number, y: number): number[][];
export function linearize(depth: number, znear?: number, zfar?: number): number;
export function bokeh2Blur(
  viewDepth: number,
  settings: Dof2Settings & { focalDepth: number; fstop: number },
): number;
export function bokeh2Colour(
  coords: readonly [number, number],
  blur: number,
): number[];
export function bokeh2Expected(
  bx: number,
  by: number,
  settings: Dof2Settings,
): number[];
export function bokeh2Footprint(
  bx: number,
  by: number,
  settings: Dof2Settings,
): number[][];
export function mipChain(): number[][][][];
export function sampleMip(level: number[][][], x: number, y: number): number[];
export function dofExpected(
  bx: number,
  by: number,
  settings: { focus: number; maxblur: number },
): number[];
export function dofLod(
  bx: number,
  by: number,
  settings: { focus: number; maxblur: number },
): number;
export function tolerance(value: number): number;
export function dofTolerance(value: number): number;
