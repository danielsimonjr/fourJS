/**
 * Types for the #1409e-5 trace CPU oracle `addon-scene-trace-expected.mjs`.
 */

import type { SampledTexel } from "./addon-scene-inputs-expected.d.mts";

/** One engine's harness images as flat 4-strided arrays, bottom-up. */
export interface TraceImages {
  readonly colour: number[];
  readonly depth: number[];
  readonly normal: number[];
}

/** The `SSRShader` settings one row draws, plus the harness camera. */
export interface SsrSettings {
  readonly maxDistance: number;
  readonly thickness: number;
  readonly opacity: number;
  readonly maxStep: number;
  readonly near: number;
  readonly far: number;
}

/** The native `createScreenSpaceReflectionPass` settings one row draws. */
export interface NativeSsrSettings {
  readonly maxDistance: number;
  readonly thickness: number;
  readonly opacity: number;
  readonly maxStep?: number;
  readonly unrolled?: number;
  readonly distanceFalloff?: boolean;
  readonly near: number;
  readonly far: number;
}

/** One port result: the predicted destination pixel and the traced shape. */
export interface SsrTrace {
  readonly written: boolean;
  readonly reason: string;
  readonly steps: number;
  readonly pixel: readonly number[];
  readonly away?: number;
  readonly distance?: number;
  readonly facingHit?: number;
  readonly gap?: number;
}

/** One FXAA port result. */
export interface FxaaTrace {
  readonly skip: boolean;
  readonly pixel: readonly number[];
  readonly neighbourhood?: Record<string, number>;
  readonly contrast?: number;
  readonly pixelBlend?: number;
  readonly edgeBlend?: number;
  readonly finalBlend?: number;
  readonly isHorizontal?: boolean;
}

/** One scheduled row: id, module, the varied uniform (null when pinned) and its values. */
export interface TraceRow {
  readonly id: string;
  readonly module: "SSRShader" | "FXAAShader";
  readonly uniform: string | null;
  readonly values: readonly number[];
  readonly settings: Record<string, number>;
}

/** The r187 `perspectiveDepthToViewZ` transcription. */
export declare function perspectiveDepthToViewZ(
  depth: number,
  near: number,
  far: number,
): number;

/** The CPU `SSRShader` pixel at one texel, over one image set. */
export declare function ssrShaderExpected(
  images: TraceImages,
  settings: SsrSettings,
  bx: number,
  by: number,
): SsrTrace;

/** The CPU `createScreenSpaceReflectionPass` pixel at one texel. */
export declare function nativeSsrExpected(
  images: TraceImages,
  settings: NativeSsrSettings,
  bx: number,
  by: number,
): SsrTrace;

/** The CPU r187 `FXAAShader` pixel at one texel. */
export declare function fxaaShaderExpected(
  images: TraceImages,
  bx: number,
  by: number,
): FxaaTrace;

/** The CPU fourJS `{kind: "fxaa"}` pixel at one texel. */
export declare function fxaaNativeExpected(
  images: TraceImages,
  bx: number,
  by: number,
): FxaaTrace;

/** r187 `FXAAShader.js`'s transcribed threshold constants. */
export declare const FXAA_CONTRAST_THRESHOLD: number;
export declare const FXAA_RELATIVE_THRESHOLD: number;
export declare const FXAA_SUBPIXEL_BLENDING: number;
export declare const FXAA_EDGE_STEPS: readonly number[];
export declare const FXAA_EDGE_GUESS: number;

/** The fourJS effect tier's transcribed fxaa constants. */
export declare const NATIVE_FXAA_CONTRAST_FLOOR: number;
export declare const NATIVE_FXAA_RELATIVE_SLOPE: number;
export declare const NATIVE_FXAA_REDUCE_SCALE: number;
export declare const NATIVE_FXAA_REDUCE_FLOOR: number;
export declare const NATIVE_FXAA_DIRECTION_CLAMP: number;

/** The texels every SSR row samples. */
export declare const SSR_TEXELS: readonly SampledTexel[];

/** The `MAX_STEP` define the page sets (the resolution diagonal, as r187's `SSRPass`). */
export declare const SSR_MAX_STEP: number;

/** One-pixel samples fourJS's unrolled reflection march covers on the harness. */
export declare const NATIVE_SSR_UNROLLED_STEPS: number;

/** The pinned SSR opacity (1: the two composite conventions coincide). */
export declare const SSR_OPACITY: number;

/** The `SSRShader` rows. */
export declare const SSR_ROWS: readonly TraceRow[];

/** The texels the FXAA row samples. */
export declare const FXAA_TEXELS: readonly SampledTexel[];

/** The `FXAAShader` row. */
export declare const FXAA_ROWS: readonly TraceRow[];

/** Every row this packet draws, in page order. */
export declare const TRACE_ROWS: readonly TraceRow[];

/** The harness images as the #1409e-0 oracle's centre-ray field. */
export declare function analyticImages(): TraceImages;
