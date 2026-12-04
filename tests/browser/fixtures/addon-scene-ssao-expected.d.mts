/**
 * Types for the #1409e-4 CPU oracle `addon-scene-ssao-expected.mjs`.
 */

import type { SampledTexel } from "./addon-scene-inputs-expected.d.mts";

/** One engine-read pair of harness images handed to the oracle. */
export interface SceneImages {
  readonly depth: readonly number[];
  /** Packed view normals; omit to use the oracle's own analytic ray normals. */
  readonly normal?: readonly number[];
  /** RGBA-interleaved RGBA8 colour as [0, 1] floats; omit for the analytic field. */
  readonly colour?: readonly number[];
}

/** `kernelRadius`, `minDistance` and `maxDistance` for the SSAO rows. */
export interface SsaoSettings {
  readonly kernelRadius: number;
  readonly minDistance: number;
  readonly maxDistance: number;
}

/** `lumaPhi` and `depthPhi` for the Poisson rows. */
export interface PoissonSettings {
  readonly lumaPhi: number;
  readonly depthPhi: number;
}

/** One scheduled comparison row. */
export interface Row {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: readonly number[];
  readonly settings: Record<string, number>;
}

export const TEXELS: readonly SampledTexel[];
export const PROJECTION: readonly number[];
export const PROJECTION_INVERSE: readonly number[];
export const SSAO_KERNEL: readonly (readonly [number, number, number])[];
export const SSAO_KERNEL_SIZE: number;
export const SSAO_NOISE_BYTES: Uint8Array;
export const POISSON_SAMPLE_VECTORS: readonly (readonly [
  number,
  number,
  number,
])[];
export const POISSON_SAMPLES: number;
export const POISSON_NOISE_BYTES: Uint8Array;
export const ROWS: readonly Row[];

export function perspectiveDepthToViewZ(depth: number): number;
export function halfFloatOf(value: number): number;
export function ssaoExpected(
  bx: number,
  by: number,
  settings: SsaoSettings,
  images?: SceneImages,
): readonly [number, number, number, number] | null;
export function ssaoThresholdMargins(
  bx: number,
  by: number,
  settings: SsaoSettings,
): readonly (readonly [number, number])[] | null;
export function poissonExpected(
  bx: number,
  by: number,
  settings: PoissonSettings,
  images?: SceneImages,
): readonly [number, number, number, number] | null;
export function expected(
  row: Row,
  bx: number,
  by: number,
  images?: SceneImages,
): readonly [number, number, number, number] | null;
export function tolerance(value: number): number;
export function engineTolerance(value: number): number;
export const POISSON_MEASURED_DELTA: number;
export function singleSurfaceFootprint(bx: number, by: number): boolean;
export function poissonFootprint(
  bx: number,
  by: number,
): readonly (readonly [number, number])[];
export function analyticEligible(row: Row, bx: number, by: number): boolean;
