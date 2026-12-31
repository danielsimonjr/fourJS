import { createAmbientOcclusionPass, type RenderTarget } from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { resolveDepthSource } from "./depth-helpers.js";

/** Screen-space ambient occlusion pass backed by native `@fourjs/render` `createAmbientOcclusionPass`. */
export class SSAOPass extends Pass {
  static readonly OUTPUT = {
    Default: 0,
    SSAO: 1,
    Blur: 2,
    Depth: 3,
    Normal: 4,
  } as const;

  scene: Object3D;
  camera: Camera;
  width: number;
  height: number;
  kernelSize: number;
  kernelRadius = 8;
  minDistance = 0.005;
  maxDistance = 0.1;
  intensity = 1;
  output: number = SSAOPass.OUTPUT.Default;
  #depthSource?: RenderTarget;

  constructor(
    scene: Object3D,
    camera: Camera,
    width = 512,
    height = 512,
    kernelSize = 32,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.width = width;
    this.height = height;
    this.kernelSize = kernelSize;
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
    const radius = Math.max(0.01, this.kernelRadius * 0.125);
    const pass = createAmbientOcclusionPass({
      source: resolved.source,
      camera: this.camera.native,
      target: target?.native ?? null,
      radius,
      intensity: this.intensity,
    });
    renderer.native.renderEffect(pass);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#depthSource?.dispose();
    this.#depthSource = undefined;
    super.dispose();
  }
}
