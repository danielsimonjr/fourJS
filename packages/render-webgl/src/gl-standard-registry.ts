/**
 * The standard pipeline's registration slot (§59, §62; 2026-09-11) — the
 * lazily-filled module `let` that keeps §59's metallic-roughness program and
 * its GLSL out of every bundle that never draws a `StandardMaterial`.
 *
 * The seventh application of the seam `gl-skinning-registry.ts` states in
 * full (pipeline-cost law, R-6): `WebglRenderer` imports **this** module —
 * one `let` and three functions — and never `gl-standard.ts`; an application
 * opts in with
 *
 * ```ts
 * import { registerStandardPipeline } from "@fourjs/render-webgl";
 * registerStandardPipeline();
 * ```
 *
 * which is what links the heavy module. The renderer resolves this slot on
 * the first `"standard"` item of a frame; a `null` answer skips the draw with
 * a one-time §85 development warning naming the fix — absence, never a
 * Lambert stand-in, because a value must not become a different picture.
 * `StandardMaterial` is a core §57 family; moving it behind a seam was an
 * owner decision (2026-09-11), taken once the three sibling seams had
 * measured what an eager pipeline costs every bundle.
 */

import type { Camera, Node } from "@fourjs/scene";
import type { TextureCache } from "./gl-texture.js";
import type { Matrix4 } from "@fourjs/math";
import type {
  EnvironmentLight,
  SceneLights,
  StandardRenderItem,
  TransmissionCapture,
} from "@fourjs/render";

import type { WebglContext } from "./gl-program.js";

/** Texture unit reserved for a standard material's environment cube. */
export const ENVIRONMENT_TEXTURE_UNIT = 7;

/**
 * The surface the renderer's draw loop needs from §59's program —
 * `StandardProgram`'s contract, structural so the renderer never names the
 * class that implements it.
 */
export interface StandardPipeline {
  /** Tracks whether this compiled GL program includes the optional native wood evaluator. */
  readonly woodReady?: boolean;
  /** Makes this the current program. */
  use(): void;
  /** Uploads `projection * view`, once per viewport. */
  setViewProjection(matrix: Matrix4): void;
  /** Uploads one render item's world matrix. */
  setModel(matrix: Matrix4): void;
  /** Uploads the base colour, scaled by its opacity. */
  setBaseColor(
    color: readonly [number, number, number, number],
    opacity?: number,
    alphaCutoff?: number | null,
    vertexColors?: boolean,
    unlitMode?: number,
  ): void;
  /** Uploads metalness, roughness and the emissive term. */
  setSurface(
    metalness: number,
    roughness: number,
    emissive: readonly [number, number, number],
    dielectricReflectance?: number,
    clearcoat?: number,
    clearcoatRoughness?: number,
    clearcoatNormalScale?: number,
    clearcoatNormalScaleY?: number,
  ): void;
  /** Selects dielectric strength, tint and authored texture flags. */
  setDiffuseTransmission?(
    weight: number,
    color: readonly number[],
    roughness?: number,
    lightMapIntensity?: number,
    retroreflectivity?: number,
  ): void;
  setVolume?(
    color: readonly number[] | undefined,
    distance: number | undefined,
  ): void;
  setTransmission?(
    weight: number,
    thickness: number,
    ior: number,
    dispersion: number,
    diffuseWeight?: number,
  ): void;
  /** Uploads thin-film strength, IOR and its nanometre thickness interval. */
  /** Sets specular stretch and tangent-space rotation. */
  setAnisotropy?(
    strength: number,
    rotation: number,
    flipY: boolean,
    hasTangent: boolean,
  ): void;
  setFilm?(weight: number, ior: number, range: readonly [number, number]): void;
  setSheen?(color: readonly number[], roughness: number): void;
  setSpecular?(
    intensity?: number,
    color?: readonly number[],
    maps?: number,
  ): void;
  /** Selects the cube-map lighting strength for this view. */
  setEnvironment(
    intensity: number,
    maxLod?: number,
    orientation?: Float32Array,
  ): void;
  /** Uploads the scene ambient term (§68). */
  setAmbientLight(color: readonly [number, number, number]): void;
  /** Uploads the directional light (§68). */
  setDirectionalLight(
    direction: { readonly x: number; readonly y: number; readonly z: number },
    color: readonly [number, number, number],
  ): void;
  /** Uploads the frame's point and spot lights, or nothing (§68, R-17). */
  setPunctualLights(lights: SceneLights): void;
  /** Uploads the frame's hemisphere, or nothing (§68). */
  setHemisphereLight(lights: SceneLights): void;
  /** Uploads the frame's shadow state, or nothing (§69, R-18). */
  setShadow(lights: SceneLights): void;
  /** Switches the shadow comparison per draw (§49's `receiveShadow`). */
  setReceivesShadow(receiving: boolean): void;
  /** Uploads the eye position the specular lobe needs. */
  /** Actual eye translation for local procedural materials in perspective and orthographic views. */
  setWoodEye?(eye: ArrayLike<number>): void;
  setCameraPosition(x: number, y: number, z: number, w?: number): void;
  /**
   * Selects the albedo, metal-roughness, emissive, normal and occlusion map
   * switches.
   *
   * The last two were added with the S59 normalMap/occlusionMap WebGL work and
   * reached both `StandardProgram` and the renderer's draw loop, but not this
   * seam - so the renderer's five-argument call failed to compile against its
   * own contract (TS2554). Kept optional so an implementation that predates the
   * maps still satisfies the interface.
   */
  setFeatures(
    useMap: boolean,
    useMetalRoughnessMap?: boolean,
    useEmissiveMap?: boolean,
    useNormalMap?: boolean,
    useOcclusionMap?: boolean,
  ): void;
  /**
   * Uploads the glTF normal-scale and occlusion-strength factors.
   *
   * Offset-encoded by the implementation so GL's zero-initialised uniforms are
   * the glTF defaults; callers pass the material values directly.
   */
  setMapFactors(
    normalScale?: number,
    occlusionStrength?: number,
    normalScaleY?: number,
  ): void;
  /** Updates the texture-coordinate transforms used by the five texture slots. */
  setTextureTransforms?(rows: Float32Array | null, version: number): void;
  /** Deletes the program. Live context only; idempotent. */
  dispose(): void;
}

/**
 * What `registerStandardPipeline()` installs: a factory the renderer calls
 * **once per context, on the first `"standard"` item** — never at
 * initialize, so a scene with no `StandardMaterial` issues the byte-identical
 * GL sequence it always did, and never per frame.
 */
export interface StandardPipelineFactory {
  /**
   * Compiles the program on `gl`. May throw `SHADER_COMPILATION_FAILED`
   * (§89); the renderer catches it — §61 forbids a frame from throwing —
   * warns once, and draws no standard surface on that context.
   */
  create(gl: WebglContext): StandardPipeline;
  /** Allocates camera-specific refraction targets for this renderer. */
  createTransmissionCapture?(): TransmissionCapture;
}

/** The frame supplies the texture cache and tracks any borrowed unit for cleanup. */
export type BindStandardTexture = (
  unit: number,
  source: NonNullable<StandardRenderItem["material"]["map"]>,
) => boolean;

/** Internal native bindings shared by the ordinary and instanced standard programs. */
export interface StandardMaterialBindings extends StandardPipeline {
  applyViewLighting(
    program: StandardPipeline,
    lights: SceneLights,
    camera: Camera,
    root: Node,
    textures: TextureCache,
    environment?: EnvironmentLight,
  ): boolean;
  baseMap(
    material: StandardRenderItem["material"],
  ): StandardRenderItem["material"]["map"];
  applyMaterial(
    program: StandardPipeline,
    material: StandardRenderItem["material"],
    hasMap: boolean,
    vertexColors: boolean,
    bind: BindStandardTexture,
    model: Matrix4,
    receivesShadow: boolean,
    view: Parameters<TransmissionCapture["texture"]>[0],
    hasTangent: boolean,
  ): void;
  releaseMaps(
    units: number,
    nodeUnits: number,
    albedoBound: boolean,
    mapUnitActive: boolean,
  ): void;
}
interface NativeStandardFactory extends StandardPipelineFactory {
  create(
    gl: WebglContext,
    capture?: TransmissionCapture,
  ): StandardMaterialBindings;
}

/** The slot. `null` until `registerStandardPipeline()` fills it. */
let standardFactory: NativeStandardFactory | null = null;

/**
 * Installs `factory` as the process's standard pipeline. Called by
 * `registerStandardPipeline()` (`gl-standard.ts`); replaces any previous
 * factory — renderers that already compiled keep their program.
 */
export function setStandardPipelineFactory(
  factory: NativeStandardFactory,
): void {
  standardFactory = factory;
}

/**
 * The registered factory, or `null` — read by `WebglRenderer` on the first
 * `"standard"` item it meets. One function call; no allocation.
 */
export function resolveStandardPipelineFactory(): NativeStandardFactory | null {
  return standardFactory;
}

/**
 * Empties the slot — for tests that must exercise the unregistered path after
 * another suite registered (the `clearRegisteredSkinningPipeline` precedent).
 * Not an application API.
 */
export function clearRegisteredStandardPipeline(): void {
  standardFactory = null;
}
