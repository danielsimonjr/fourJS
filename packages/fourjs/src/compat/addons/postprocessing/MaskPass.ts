import { UnlitMaterial } from "@fourjs/materials";
import type { RenderTarget, RenderTargetTexture } from "@fourjs/render";
import {
  createFullscreenViewport,
  type Scene as NativeScene,
} from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import { Pass, type PassRenderer, type PassTarget } from "./Pass.js";
import { ensureLinearTarget } from "./depth-helpers.js";

/**
 * Captures a scene silhouette as a coverage mask for subsequent passes in
 * `EffectComposer` until cleared by `ClearMaskPass`.
 */
export class MaskPass extends Pass {
  readonly isMaskPass = true;
  override clear = true;
  override needsSwap = false;
  inverse = false;
  scene: Object3D;
  camera: Camera;
  readonly #material = new UnlitMaterial({
    color: [1, 1, 1, 1],
    side: "double",
  });
  #coverage?: RenderTarget;

  constructor(scene: Object3D, camera: Camera) {
    super();
    this.scene = scene;
    this.camera = camera;
  }

  /** Latest captured coverage mask texture (`red >= 0.5` inside the mask). */
  get coverageTexture(): RenderTargetTexture | undefined {
    return this.#coverage && !this.#coverage.disposed
      ? this.#coverage.colorTexture
      : undefined;
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    _maskActive = false,
  ): void {
    this.assertLive();
    this.#coverage = ensureLinearTarget(
      this.#coverage,
      readBuffer.width,
      readBuffer.height,
      { float: false, depthTexture: true },
    );
    const nativeScene = this.scene.native as NativeScene;
    const previous = nativeScene.overrideMaterial;
    const view = {
      ...createFullscreenViewport(this.camera.native),
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    };
    try {
      nativeScene.overrideMaterial = this.#material;
      renderer.native.render(nativeScene, [view], undefined, this.#coverage);
    } finally {
      nativeScene.overrideMaterial = previous;
    }
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#coverage?.dispose();
    this.#coverage = undefined;
    this.#material.dispose();
    super.dispose();
  }
}

/** Clears an active `MaskPass` scope inside `EffectComposer`. */
export class ClearMaskPass extends Pass {
  readonly isClearMaskPass = true;
  override needsSwap = false;

  override render(
    _renderer: PassRenderer,
    _writeBuffer: PassTarget,
    _readBuffer: PassTarget,
    _deltaTime = 0,
    _maskActive = false,
  ): void {
    this.assertLive();
  }
}
