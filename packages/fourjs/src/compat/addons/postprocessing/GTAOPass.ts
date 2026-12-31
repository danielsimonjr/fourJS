import {
  COPY_EFFECT,
  createGroundTruthAmbientOcclusionPasses,
  type GroundTruthAmbientOcclusionOptions,
  type RenderTarget,
} from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Box3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  drawEffect,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import {
  ensureScratchPair,
  resolveDepthSource,
  submitPasses,
} from "./depth-helpers.js";

/** Ground-Truth Ambient Occlusion (GTAO) parameters accepted by `updateGtaoMaterial`. */
export interface GTAOMaterialParameters {
  radius?: number;
  distanceExponent?: number;
  thickness?: number;
  scale?: number;
  samples?: number;
  distanceFallOff?: number;
  screenSpaceRadius?: boolean;
}

/** Poisson-denoiser parameters accepted by `updatePdMaterial`. */
export interface GTAODenoiseParameters {
  lumaPhi?: number;
  depthPhi?: number;
  normalPhi?: number;
  radius?: number;
  radiusExponent?: number;
  rings?: number;
  samples?: number;
}

/** Ground-Truth Ambient Occlusion pass backed by native `@fourjs/render` `createGroundTruthAmbientOcclusionPasses`. */
export class GTAOPass extends Pass {
  static readonly OUTPUT = {
    Off: -1,
    Default: 0,
    Diffuse: 1,
    Depth: 2,
    Normal: 3,
    AO: 4,
    Denoise: 5,
  } as const;

  scene: Object3D;
  camera: Camera;
  width: number;
  height: number;
  output: number = GTAOPass.OUTPUT.Default;
  blendIntensity = 1;
  clipBox?: Box3;
  readonly #ao: Required<GTAOMaterialParameters> = {
    radius: 0.25,
    distanceExponent: 1,
    thickness: 1,
    scale: 1,
    samples: 16,
    distanceFallOff: 1,
    screenSpaceRadius: false,
  };
  readonly #pd: Required<GTAODenoiseParameters> = {
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 8,
    radiusExponent: 1,
    rings: 2,
    samples: 16,
  };
  #depthSource?: RenderTarget;
  #scratch?: [RenderTarget, RenderTarget];

  constructor(
    scene: Object3D,
    camera: Camera,
    width = 512,
    height = 512,
    _parameters?: Record<string, unknown>,
    aoParameters?: GTAOMaterialParameters,
    pdParameters?: GTAODenoiseParameters,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.width = width;
    this.height = height;
    if (aoParameters) this.updateGtaoMaterial(aoParameters);
    if (pdParameters) this.updatePdMaterial(pdParameters);
  }

  /** Update GTAO horizon-search parameters. */
  updateGtaoMaterial(parameters: GTAOMaterialParameters): void {
    Object.assign(this.#ao, parameters);
  }

  /** Update cross-bilateral Poisson denoiser parameters. */
  updatePdMaterial(parameters: GTAODenoiseParameters): void {
    Object.assign(this.#pd, parameters);
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    this.width = width;
    this.height = height;
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    if (this.output === GTAOPass.OUTPUT.Off) {
      drawEffect(renderer, readBuffer, target, COPY_EFFECT);
      return;
    }
    checkBuffers(renderer, readBuffer, target);
    const float = Boolean(renderer.native.capabilities.floatRenderTargets);
    const resolved = resolveDepthSource(
      renderer,
      readBuffer,
      this.scene.native as NativeScene,
      this.camera.native,
      this.#depthSource,
      float,
    );
    this.#depthSource = resolved.owned;
    this.#scratch = ensureScratchPair(
      this.#scratch,
      resolved.source.width,
      resolved.source.height,
      float,
    );
    const outputMap: Record<
      number,
      NonNullable<GroundTruthAmbientOcclusionOptions["output"]>
    > = {
      [GTAOPass.OUTPUT.Default]: "composite",
      [GTAOPass.OUTPUT.Diffuse]: "diffuse",
      [GTAOPass.OUTPUT.Depth]: "depth",
      [GTAOPass.OUTPUT.Normal]: "normal",
      [GTAOPass.OUTPUT.AO]: "raw",
      [GTAOPass.OUTPUT.Denoise]: "denoised",
    };
    const passes = createGroundTruthAmbientOcclusionPasses({
      source: resolved.source,
      camera: this.camera.native,
      scratch: this.#scratch,
      target: target?.native ?? null,
      output: outputMap[this.output] ?? "composite",
      radius: this.#ao.radius,
      screenSpaceRadius: this.#ao.screenSpaceRadius,
      thickness: this.#ao.thickness,
      distanceExponent: this.#ao.distanceExponent,
      distanceFalloff: this.#ao.distanceFallOff,
      scale: this.#ao.scale,
      samples: this.#ao.samples,
      intensity: this.blendIntensity,
      clipBox: this.clipBox,
      denoiseRadius: this.#pd.radius,
      denoiseSamples: this.#pd.samples,
      denoiseRings: this.#pd.rings,
      denoiseRadiusExponent: this.#pd.radiusExponent,
      lumaPhi: this.#pd.lumaPhi,
      depthPhi: this.#pd.depthPhi,
      normalPhi: this.#pd.normalPhi,
    });
    submitPasses(renderer, passes);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#depthSource?.dispose();
    this.#scratch?.[0].dispose();
    this.#scratch?.[1].dispose();
    this.#depthSource = undefined;
    this.#scratch = undefined;
    super.dispose();
  }
}
