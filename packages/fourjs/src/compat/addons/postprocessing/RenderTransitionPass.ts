import { createSceneTransitionPass, type RenderTarget } from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import type { Texture } from "../../texture.js";
import {
  Pass,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { ensureLinearTarget, toClearTuple } from "./depth-helpers.js";

/** Crossfade and red-channel mask transition pass between two scenes. */
export class RenderTransitionPass extends Pass {
  override needsSwap = false;
  sceneA: Object3D;
  cameraA: Camera;
  sceneB: Object3D;
  cameraB: Camera;
  transition = 0;
  threshold = 0.3;
  useTexture = true;
  texture: Texture | null = null;
  #targetA?: RenderTarget;
  #targetB?: RenderTarget;

  constructor(
    sceneA: Object3D,
    cameraA: Camera,
    sceneB: Object3D,
    cameraB: Camera,
  ) {
    super();
    this.sceneA = sceneA;
    this.cameraA = cameraA;
    this.sceneB = sceneB;
    this.cameraB = cameraB;
  }

  /** Set the transition progress in `[0, 1]`. */
  setTransition(value: number): void {
    this.transition = value;
  }

  /** Enable or disable mask-texture transitions. */
  useTextureThreshold(value: boolean): void {
    this.useTexture = value;
  }

  /** Set the transition mask softness threshold in `[0, 1]`. */
  setTextureThreshold(value: number): void {
    this.threshold = value;
  }

  /** Assign a transition mask texture whose red channel controls reveal order. */
  setTexture(value: Texture | null): void {
    this.texture = value;
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const width = readBuffer.width;
    const height = readBuffer.height;
    const float = Boolean(renderer.native.capabilities.floatRenderTargets);
    this.#targetA = ensureLinearTarget(this.#targetA, width, height, {
      float,
      depthTexture: true,
    });
    this.#targetB = ensureLinearTarget(this.#targetB, width, height, {
      float,
      depthTexture: true,
    });
    const clearColor = toClearTuple(null, null, renderer);
    renderer.native.render(
      this.sceneA.native,
      [{ ...createFullscreenViewport(this.cameraA.native), clearColor }],
      undefined,
      this.#targetA,
    );
    renderer.native.render(
      this.sceneB.native,
      [{ ...createFullscreenViewport(this.cameraB.native), clearColor }],
      undefined,
      this.#targetB,
    );
    const target = destination(this, readBuffer);
    const pass = createSceneTransitionPass({
      from: this.#targetA,
      to: this.#targetB,
      progress: Math.max(0, Math.min(1, this.transition)),
      mask: this.useTexture && this.texture ? this.texture.native : undefined,
      threshold: Math.max(0, Math.min(1, this.threshold)),
      target: target?.native ?? null,
    });
    renderer.native.renderEffect(pass);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#targetA?.dispose();
    this.#targetB?.dispose();
    this.#targetA = undefined;
    this.#targetB = undefined;
    this.texture = null;
    super.dispose();
  }
}
