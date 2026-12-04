/**
 * Types for the shared scene-input CPU oracle `addon-scene-inputs-expected.mjs`.
 */

/** One RGBA colour. */
export type Rgba = readonly [number, number, number, number];

/** One packed RGB triple. */
export type Rgb = readonly [number, number, number];

/** The camera pose both engines receive from the oracle's own basis. */
export interface CameraPose {
  readonly position: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
}

/** Which surface one texel's ray hits. */
export type SurfaceKind = "background" | "box" | "sphere";

/** One texel's oracle value: surface kind, colour, window depth, packed normal. */
export interface SceneTexel {
  readonly kind: SurfaceKind;
  readonly color: readonly [number, number, number, number];
  readonly depth: number;
  readonly normal: readonly [number, number, number];
}

/** Sphere tessellation both engines are asked for. */
export interface SphereSegments {
  readonly widthSegments: number;
  readonly heightSegments: number;
}

/** One sampled texel's name and address. */
export interface SampledTexel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
}

export const SIZE: number;
export const FIELD_OF_VIEW: number;
export const ASPECT: number;
export const NEAR: number;
export const FAR: number;
export const EYE: readonly [number, number, number];
export const TARGET: readonly [number, number, number];
export const UP: readonly [number, number, number];
export const CLEAR: readonly [number, number, number, number];
export const BOX_COLOR: readonly [number, number, number, number];
export const SPHERE_COLOR: readonly [number, number, number, number];
export const BOX_HALF: number;
export const SPHERE_CENTER: readonly [number, number, number];
export const SPHERE_RADIUS: number;
export const SPHERE_SEGMENTS: SphereSegments;
export const COLOR_UNIT: number;
export const GATES: readonly SampledTexel[];
export const OCCLUSION_GATES: readonly SampledTexel[];
export const SILHOUETTES: readonly SampledTexel[];
export const SAMPLED_TEXELS: readonly SampledTexel[];

export function cameraPose(): CameraPose;
export function toView(
  v: readonly [number, number, number],
): readonly [number, number, number];
export function sphereCenterView(): readonly [number, number, number];
export function packNormalToRGB(normal: readonly [number, number, number]): Rgb;
export function unpackRGBToNormal(rgb: readonly [number, number, number]): Rgb;
export function windowDepth(distance: number): number;
export function sceneTexel(bx: number, by: number): SceneTexel;
/** One texel's channels, as {@link bilinearSample}'s lookup returns them. */
export type TexelLookup = (bx: number, by: number) => readonly number[];

/**
 * Bilinear sample at a continuous texel coordinate, clamp-to-edge.
 * `(0.5, 0.5)` is the centre of texel `(0, 0)`.
 */
export function bilinearSample(
  texel: TexelLookup,
  x: number,
  y: number,
  width?: number,
  height?: number,
): number[];

/** The texels a bilinear sample at `(x, y)` mixes, clamped into the image. */
export function bilinearFootprint(
  x: number,
  y: number,
  width?: number,
  height?: number,
): number[][];

/** SwiftShader's runtime `sin`, float32, for uniform-driven GLSL `sin`. */
export function swiftShaderSin(angle: number): number;

/** SwiftShader's runtime `cos`, float32, for uniform-driven GLSL `cos`. */
export function swiftShaderCos(angle: number): number;

export function halfFloatUnit(value: number): number;
export function floatTolerance(value: number): number;
export const MIN_GATE_DEPTH_GAP: number;
export const SPHERE_NORMAL_DEVIATION: number;
