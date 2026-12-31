import {
  SSAARenderPass as NativeSSAARenderPass,
  type RenderTarget,
} from "@fourjs/render";
import type { ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import { Pass, type PassRenderer, type PassTarget } from "./Pass.js";
import {
  ensureLinearTarget,
  presentToScreen,
  toClearTuple,
} from "./depth-helpers.js";

/** Spatial supersampling antialiasing pass backed by native `@fourjs/render` `SSAARenderPass`. */
export class SSAARenderPass extends Pass {
  override needsSwap = false;
  scene: Object3D;
  camera: Camera;
  clearColor: ColorRepresentation;
  clearAlpha: number;
  stencilBuffer = false;
  readonly #native = new NativeSSAARenderPass();
  #screenScratch?: RenderTarget;

  constructor(
    scene: Object3D,
    camera: Camera,
    clearColor: ColorRepresentation = 0x000000,
    clearAlpha = 0,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.clearColor = clearColor;
    this.clearAlpha = clearAlpha;
  }

  /** Subpixel sample level from 0 (1 sample) to 5 (32 samples). */
  get sampleLevel(): number {
    return this.#native.sampleLevel;
  }
  set sampleLevel(value: number) {
    this.#native.sampleLevel = value;
  }

  /** Enable r187 rounding-bias compensation across accumulated subpixel weights. */
  get unbiased(): boolean {
    return this.#native.unbiased;
  }
  set unbiased(value: boolean) {
    this.#native.unbiased = value;
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const clearColor = toClearTuple(this.clearColor, this.clearAlpha, renderer);
    if (this.renderToScreen) {
      const float = Boolean(renderer.native.capabilities.floatRenderTargets);
      this.#screenScratch = ensureLinearTarget(
        this.#screenScratch,
        readBuffer.width,
        readBuffer.height,
        { float },
      );
      this.#native.render(
        renderer.native,
        this.scene.native,
        this.camera.native,
        this.#screenScratch,
        clearColor,
      );
      presentToScreen(renderer, this.#screenScratch);
      return;
    }
    this.#native.render(
      renderer.native,
      this.scene.native,
      this.camera.native,
      readBuffer.native,
      clearColor,
    );
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#screenScratch?.dispose();
    this.#screenScratch = undefined;
    this.#native.dispose();
    super.dispose();
  }
}
