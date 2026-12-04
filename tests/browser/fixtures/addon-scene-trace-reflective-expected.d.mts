/**
 * Types for the #1409e-5 reflective-camera CPU images.
 */

import type { TraceImages } from "./addon-scene-trace-expected.d.mts";

export const REFLECTIVE_EYE: readonly number[];
export const REFLECTIVE_TARGET: readonly number[];
export const REFLECTIVE_SETTINGS: {
  readonly maxDistance: number;
  readonly thickness: number;
  readonly opacity: number;
};
export const REFLECTIVE_TEXELS: readonly {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}[];

export declare function reflectiveBasis(
  eye: readonly number[],
  target: readonly number[],
): { readonly x: number[]; readonly y: number[]; readonly z: number[] };

export declare function reflectiveImages(
  eye?: readonly number[],
  target?: readonly number[],
): TraceImages;

export declare function reflectiveCameraPose(
  eye?: readonly number[],
  target?: readonly number[],
): { readonly position: number[]; readonly quaternion: number[] };
