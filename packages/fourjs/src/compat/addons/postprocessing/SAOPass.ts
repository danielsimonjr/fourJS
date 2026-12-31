import {
  createScalableObscurancePasses,
  type RenderTarget,
} from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import { Vector2 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import {
  ensureScratchPair,
  resolveDepthSource,
  submitPasses,
} from "./depth-helpers.js";

/** Scalable Ambient Obscurance pass backed by native `@fourjs/render` `createScalableObscurancePasses`. */
export class SAOPass extends Pass {
  static readonly OUTPUT = {
    Default: 0,
    SAO: 1,
    Normal: 2,
  } as const;

  scene: Object3D;
  camera: Camera;
  resolution: Vector2;
  readonly params = {
    output: SAOPass.OUTPUT.Default as number,
    saoBias: 0.5,
    saoIntensity: 0.18,
    saoScale: 1,
    saoKernelRadius: 100,
    saoMinResolution: 0,
    saoBlur: true,
    saoBlurRadius: 8,
    saoBlurStdDev: 4,
    saoBlurDepthCutoff: 0.01,
  };
  #depthSource?: RenderTarget;
  #scratch?: [RenderTarget, RenderTarget];

  constructor(
    scene: Object3D,
    camera: Camera,
    resolution: Vector2 = new Vector2(256, 256),
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.resolution = new Vector2(resolution.x, resolution.y);
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    this.resolution.set(width, height);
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
    const p = this.params;
    const blurRadius = p.saoBlur
      ? Math.max(0, Math.min(12, Math.round(p.saoBlurRadius)))
      : 0;
    if (blurRadius > 0) {
      this.#scratch = ensureScratchPair(
        this.#scratch,
        resolved.source.width,
        resolved.source.height,
        float,
      );
    }
    const passes = createScalableObscurancePasses({
      source: resolved.source,
      camera: this.camera.native,
      target: target?.native ?? null,
      scratch: blurRadius > 0 ? this.#scratch : undefined,
      output: p.output === SAOPass.OUTPUT.SAO ? "visibility" : "composite",
      kernelRadius: p.saoKernelRadius,
      scale: p.saoScale,
      bias: p.saoBias,
      minResolution: p.saoMinResolution,
      intensity: p.saoIntensity,
      blurRadius,
      blurStdDev: p.saoBlurStdDev,
      blurDepthCutoff: p.saoBlurDepthCutoff,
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
