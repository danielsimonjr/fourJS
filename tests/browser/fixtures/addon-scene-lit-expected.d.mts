/**
 * Types for the `SubsurfaceScatteringShader` / `ToonShader` CPU oracle
 * (`addon-scene-lit-expected.mjs`) of the #1409e-7 scene-input packet.
 */

/** One texel's lit-shading frame: analytic view-space normal and view direction. */
export interface LitFrame {
  readonly normal: readonly number[];
  readonly viewDir: readonly number[];
}

/** The subsurface configuration every row draws, with one `thicknessPower`. */
export interface SubsurfaceUniforms {
  readonly diffuse: readonly number[];
  readonly specular: readonly number[];
  readonly shininess: number;
  readonly thicknessMapValue: number;
  readonly thicknessColor: readonly number[];
  readonly thicknessDistortion: number;
  readonly thicknessAmbient: number;
  readonly thicknessAttenuation: number;
  readonly thicknessScale: number;
  readonly lightColor: readonly number[];
  readonly lightIntensity: number;
  readonly thicknessPower?: number;
  readonly lightDirection?: readonly number[];
}

/** The toon configuration every row draws, with one `uDirLightPos`. */
export interface ToonUniforms {
  readonly baseColor: readonly number[];
  readonly lightColor: number;
  readonly ambientColor: number;
  readonly lineColor1: readonly number[];
  readonly lineColor2: readonly number[];
  readonly dirLightPos?: readonly number[];
}

/** One scheduled row: the uniform it moves and the settings it draws with. */
export interface LitRow {
  readonly id: string;
  readonly module: "SubsurfaceScatteringShader" | "ToonShader";
  readonly uniform: string;
  readonly values: readonly unknown[];
  readonly settings: Readonly<Record<string, unknown>>;
  readonly texels: readonly LitTexelSpec[];
}

/** One sampled texel: its name and its address in the harness oracle's order. */
export interface LitTexelSpec {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}

export const SIZE: number;
export const CLEAR: readonly [number, number, number, number];
export const EYE: readonly [number, number, number];
export const NEAR: number;
export const FAR: number;
export const FIELD_OF_VIEW: number;
export const LIGHT_VIEW: readonly number[];
export const LIGHT_WORLD: readonly number[];
export const LIGHT_POSITION: readonly number[];
export const SUBSURFACE_UNIFORMS: SubsurfaceUniforms;
export const TOON_UNIFORMS: ToonUniforms;
export const TOON_LIGHT_POS_SOFT: readonly number[];
export const TOON_LIGHT_POS_STEEP: readonly number[];
export const LIT_TEXELS: readonly LitTexelSpec[];
export const SUBSURFACE_ROWS: readonly LitRow[];
export const TOON_ROWS: readonly LitRow[];
export const ROW_CLEAR: readonly [number, number, number, number];
export const SUBSURFACE_MEASURED: number;
export const TOON_MEASURED: number;
export const LIT_ENGINE_MEASURED: number;
export function halfFloatUnit(value: number): number;
export function halfUnit(value: number): number;
export function sphereFrame(bx: number, by: number): LitFrame | null;
export function subsurfaceExpected(
  frame: LitFrame,
  u: SubsurfaceUniforms,
): number[];
export function subsurfaceTerms(
  frame: LitFrame,
  u: SubsurfaceUniforms,
): { readonly dotNL: number; readonly scatteringInput: number };
export function toonExpected(frame: LitFrame, u: ToonUniforms): number[];
export function litExpected(
  row: LitRow,
  bx: number,
  by: number,
): number[] | null;
export function subsurfaceTolerance(value: number): number;
export function toonTolerance(value: number): number;
export function litEngineTolerance(value: number): number;
export function sceneTexel(
  bx: number,
  by: number,
): {
  readonly kind: "background" | "box" | "sphere";
  readonly color: readonly number[];
  readonly depth: number;
  readonly normal: readonly number[];
};
