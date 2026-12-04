/**
 * The independent CPU oracle `volume-sampling-graph-check.ts` compares against.
 *
 * A `.d.mts` companion gives the TypeScript side its types; both files describe
 * the same functions.
 */

/** Voxels per axis, matching the scalar-volume template's 16³ field. */
export const SIZE: 16;
/** Render target edge in pixels. Odd, so the center pixel sits on NDC (0, 0). */
export const TARGET: 9;
/** The center texel's pixel coordinates. */
export const CENTER_TEXEL: readonly [number, number];
/** An off-axis texel pair, symmetric about the center so a flipped readback row order cannot change the compared value. */
export const OFF_AXIS_TEXELS: readonly (readonly [number, number])[];
/** Both cameras' vertical field of view in degrees. */
export const FIELD_OF_VIEW: 45;
/** The constant field density inside the unit box. */
export const DENSITY: 0.5;

/** The varying-density row's linear table: texel `k` holds `RAMP_A + RAMP_B*k`. */
export const RAMP_A: 0.14;
export const RAMP_B: 0.22;

/** One marched configuration, naming both engines' driving parameters. */
export interface VolumeRow {
  readonly id: string;
  readonly steps: number;
  readonly tint: readonly [number, number, number];
  readonly density: number;
  readonly lightIntensity: number;
  readonly scatteringNode: readonly [number, number, number] | null;
  /** Fill the field from the linear ramp instead of a constant density. */
  readonly ramp?: boolean;
}

/** The marched configurations, in order. */
export const VOLUME_ROWS: readonly VolumeRow[];

/** The world-space length of the pixel ray's segment inside the unit box. */
export function texelRayLength(px: number, py: number): number;

/** Beer–Lambert transmittance of the whole in-box segment. */
export function volumeTransmittance(density: number, rayLength: number): number;

/** The march, replayed step by step exactly as both engines accumulate it. */
export function volumeMarchExpected(row: {
  steps: number;
  tint: readonly number[];
  density: number;
  rayLength: number;
}): [number, number, number];

/** The geometric series the step recurrence sums, for cross-checking the loop. */
export function volumeMarchClosedForm(row: {
  steps: number;
  tint: readonly number[];
  density: number;
  rayLength: number;
}): [number, number, number];

/** The varying-density field's texel value, `RAMP_A + RAMP_B * k`. */
export function volumeRampTexel(k: number): number;

/** The texel index sample `j` of `steps` reads on the centre ray, before clamping. */
export function volumeRampSampleIndex(j: number, steps: number): number;

/** The ramp march accumulated back to front over the indices the shader reads. */
export function volumeRampMarchExpected(row: {
  steps: number;
  rayLength: number;
}): number;

/** The same ramp samples accumulated front to back. */
export function volumeRampMarchFrontToBack(row: {
  steps: number;
  rayLength: number;
}): number;
