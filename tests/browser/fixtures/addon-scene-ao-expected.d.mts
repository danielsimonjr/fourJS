/**
 * Types for the #1409e-3 CPU oracle `addon-scene-ao-expected.mjs`.
 */

import type { SampledTexel } from "./addon-scene-inputs-expected.d.mts";

/** One engine-read pair of harness images handed to the oracle. */
export interface AoImages {
  readonly depth: readonly number[];
  readonly normal: readonly number[];
}

/** `radius`/`scale` for GTAOShader rows. */
export interface GtaoSettings {
  readonly radius: number;
  readonly scale: number;
}

/** `kernelRadius`/`scale`/`randomSeed` for SAOShader rows. */
export interface SaoSettings {
  readonly kernelRadius: number;
  readonly scale: number;
  readonly randomSeed: number;
}

/** One scheduled comparison row. */
export interface AoRow {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: readonly number[];
  readonly settings: Record<string, number>;
}

export const AO_TEXELS: readonly SampledTexel[];
export const NOISE_SIZE: number;
export const GTAO_MEASURED_DELTA: number;
export const SAO_MEASURED_DELTA: number;

/** The noise bytes as a flat RGBA octet quadruple per texel, row-major. */
export function noiseBytes(): { data: Uint8Array; size: number };
export function halfFloatOf(value: number): number;
export function saoHash32(u: number, v: number, seed: number): number;
export function gtaoExpected(
  bx: number,
  by: number,
  settings: GtaoSettings,
  images?: AoImages,
): readonly [number, number, number, number] | null;
export function saoExpected(
  bx: number,
  by: number,
  settings: SaoSettings,
  images?: AoImages,
): readonly [number, number, number, number] | null;
export function aoExpected(
  row: AoRow,
  bx: number,
  by: number,
  images?: AoImages,
): readonly [number, number, number, number] | null;
export function aoTolerance(value: number): number;
export const AO_ROWS: readonly AoRow[];
