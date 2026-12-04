/**
 * Types for the `HalftoneShader` / `VelocityShader` CPU oracle
 * (`addon-scene-motion-expected.mjs`) of the #1409e-6 scene-input packet.
 */

/** One Halftone row's screen settings. */
export interface HalftoneSettings {
  readonly radius: number;
  readonly rotations: readonly number[];
  readonly scatter?: number;
  readonly shape?: "dot" | "ellipse" | "line" | "square" | "diamond";
  readonly blendingMode?: "linear" | "multiply" | "add" | "lighter" | "darker";
  readonly blending?: number;
  readonly greyscale?: boolean;
}

/** One sampled texel: its name and address in the harness oracle's order. */
export interface MotionTexel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}

/** One scheduled Halftone row: the uniform it moves, its values, its texels. */
export interface HalftoneRow {
  readonly id: string;
  readonly module: "HalftoneShader";
  readonly uniform: string;
  readonly values: readonly (number | boolean)[];
  readonly texels: readonly MotionTexel[];
  readonly settings: HalftoneSettings;
}

/** One velocity row's published matrices. */
export interface VelocityRow {
  readonly id: string;
  readonly module: "VelocityShader";
  readonly uniform: string;
  readonly values: readonly unknown[];
  readonly pan: readonly number[] | null;
  readonly translate: readonly number[] | null;
}

/** The three uniforms and two camera eyes of one velocity row. */
export interface VelocityMatrices {
  readonly currentEye: readonly number[];
  readonly previousEye: readonly number[];
  readonly currentProjectionViewMatrix: readonly number[];
  readonly previousProjectionViewMatrix: readonly number[];
  readonly modelMatrixPrev: readonly number[];
}

export const SIZE: number;
export const TAN_HALF_FOV: number;
export const HALFTONE_ROTATIONS: readonly number[];
export const HALFTONE_EXACT_MEASURED: number;
export const HALFTONE_SCATTER_DELTA: number;
export const VELOCITY_PACKED_MEASURED: number;
export const VELOCITY_NATIVE_MEASURED: number;
export const VELOCITY_W_DIVERGENCE: string;
export const ROW_CLEAR: readonly [number, number, number, number];
export const SILHOUETTE_EXCEPTION: { readonly bx: number; readonly by: number };
export const TEXELS: readonly MotionTexel[];
export const HALFTONE_ROWS: readonly HalftoneRow[];
export const VELOCITY_ROWS: readonly VelocityRow[];

export function worldToView(
  point: readonly number[],
  eye?: readonly number[],
): number[];
export function boxSurface(
  bx: number,
  by: number,
): { point: number[]; distance: number; axis: number } | null;
export function analyticColourBytes(bx: number, by: number): number[];
export function halftoneExpected(
  bytes: Uint8Array,
  bx: number,
  by: number,
  settings: HalftoneSettings,
): number[];
export function halftoneFootprint(
  bx: number,
  by: number,
  settings: HalftoneSettings,
): number[][];
export function halftoneUniformFootprint(
  bytes: Uint8Array,
  bx: number,
  by: number,
  settings: HalftoneSettings,
): boolean;
export function translation(t: readonly number[]): number[];
export function halftoneRand(seed: readonly number[]): number;
export function velocityMatrices(row: VelocityRow): VelocityMatrices;
export function velocityDelta(
  bx: number,
  by: number,
  row: VelocityRow,
): number[] | null;
export function packDepthToRG(value: number): number[];
export function velocityPacked(delta: readonly number[]): number[];
export function velocityNative(delta: readonly number[]): number[];
export function halfUnit(value: number): number;
export function halftoneTolerance(value: number): number;
export function halftoneRowBound(
  row: { readonly settings: HalftoneSettings },
  value: number,
): number;
export function velocityPackedTolerance(value: number): number;
export function velocityNativeTolerance(value: number): number;
