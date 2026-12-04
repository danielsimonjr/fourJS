/**
 * Types for the #1409e-1 DOF CPU oracle `addon-scene-dof-expected.mjs`.
 */

import type { SampledTexel } from "./addon-scene-inputs-expected.d.mts";

/** The `BokehShader` uniforms one row draws, with the camera constants the oracle adds. */
export interface BokehSettings {
  readonly focus: number;
  readonly aperture: number;
  readonly maxblur: number;
  readonly aspect: number;
  readonly nearClip: number;
  readonly farClip: number;
}

/** The `DepthLimitedBlurShader` settings one row draws. */
export interface DepthLimitedBlurSettings {
  readonly stdDev: number;
  readonly cutoff: number;
  readonly kernelRadius: number;
  readonly weights: readonly number[];
  readonly offsets: readonly (readonly [number, number])[];
  readonly cameraNear: number;
  readonly cameraFar: number;
}

/** One scheduled row: id, module, the varied uniform and its two values. */
export interface DofRow<
  Settings extends BokehSettings | DepthLimitedBlurSettings =
    BokehSettings | DepthLimitedBlurSettings,
> {
  readonly id: string;
  readonly module: "BokehShader" | "DepthLimitedBlurShader";
  readonly uniform: string;
  readonly values: readonly (number | string)[];
  readonly settings: Settings;
}

/** The `BokehShader` tap list as `[scale, x, y]` triples, centre first. */
export declare const BOKEH_TAPS: readonly (readonly [number, number, number])[];

/** The defocus radius r187 `BokehShader.js` computes at one texel. */
export declare function bokehDefocus(
  bx: number,
  by: number,
  settings: BokehSettings,
): number;

/** The CPU `BokehShader` pixel at one texel. */
export declare function bokehExpected(
  bx: number,
  by: number,
  settings: BokehSettings,
): readonly [number, number, number, number];

/** The CPU `DepthLimitedBlurShader` pixel at one texel. */
export declare function depthLimitedBlurExpected(
  bx: number,
  by: number,
  settings: DepthLimitedBlurSettings,
): readonly [number, number, number, number];

/** The gates every DOF row samples (the four interior object gates). */
export declare const DOF_TEXELS: readonly SampledTexel[];

/** The background gate, sampled for the depth-limited discard row. */
export declare const DOF_BACKGROUND_TEXEL: SampledTexel;

/** The gaussian weight sets' standard deviations. */
export declare const DLB_STD_DEVS: readonly number[];

/** The two depth cutoffs. */
export declare const DLB_CUTOFFS: readonly number[];

/** The depth-limited kernel radius (the shader's own default). */
export declare const DLB_KERNEL_RADIUS: number;

/** The horizontal texel offsets, centre outward. */
export declare const DLB_OFFSETS: readonly (readonly [number, number])[];

/** The `BokehShader` rows. */
export declare const BOKEH_ROWS: readonly DofRow<BokehSettings>[];

/** The `DepthLimitedBlurShader` rows. */
export declare const DLB_ROWS: readonly DofRow<DepthLimitedBlurSettings>[];

/** Every row this packet draws, in page order. */
export declare const DOF_ROWS: readonly DofRow[];

/** Distance from a texel centre to the nearest colour-field boundary, in texels. */
export declare function boundaryMargin(bx: number, by: number): number;

/** Smallest silhouette margin across a Bokeh row's tap supports. */
export declare function bokehTapMargin(settings: BokehSettings): number;

/** Smallest silhouette margin across a depth-limited row's tap texels. */
export declare function depthLimitedBlurTapMargin(
  settings: DepthLimitedBlurSettings,
): number;

/** The row's CPU oracle, dispatched on the module. */
export declare function dofExpected(
  bx: number,
  by: number,
  row: DofRow,
): readonly [number, number, number, number];

/** The r187 `perspectiveDepthToViewZ` transcription. */
export declare function perspectiveDepthToViewZ(
  depth: number,
  near: number,
  far: number,
): number;

/** The r187 `DepthLimitedBlurShader.js` gaussian transcription. */
export declare function gaussian(x: number, stdDev: number): number;

/** `BlurShaderUtils.createSampleWeights` as CPU arithmetic. */
export declare function sampleWeights(
  kernelRadius: number,
  stdDev: number,
): readonly number[];

/** Rounds a float to the nearest half-float value, ties to even. */
export declare function halfRound(value: number): number;
