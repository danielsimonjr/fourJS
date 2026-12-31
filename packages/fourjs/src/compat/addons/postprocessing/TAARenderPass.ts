import { TemporalAntialiasingPass, type RenderTarget } from "@fourjs/render";
import type { ColorRepresentation } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import type { PassRenderer, PassTarget } from "./Pass.js";
import { SSAARenderPass } from "./SSAARenderPass.js";
import {
  ensureLinearTarget,
  presentToScreen,
  toClearTuple,
} from "./depth-helpers.js";

/** Temporal antialiasing pass backed by native `@fourjs/render` `TemporalAntialiasingPass`. */
export class TAARenderPass extends SSAARenderPass {
  readonly #temporal = new TemporalAntialiasingPass();
  #screenScratch?: RenderTarget;

  constructor(
    scene: Object3D,
    camera: Camera,
    clearColor: ColorRepresentation = 0x000000,
    clearAlpha = 0,
  ) {
    super(scene, camera, clearColor, clearAlpha);
    this.sampleLevel = 0;
    this.#temporal.accumulate = false;
  }

  /** Accumulate subpixel jittered samples across frames when true. */
  get accumulate(): boolean {
    return this.#temporal.accumulate;
  }
  set accumulate(value: boolean) {
    this.#temporal.accumulate = value;
  }

  /** Number of accumulated subpixel frames in history (`0..32`). */
  get accumulateIndex(): number {
    return this.#temporal.sampleCount;
  }

  /** Restart temporal accumulation after camera or scene changes. */
  reset(): void {
    this.assertLive();
    this.#temporal.reset();
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    this.#temporal.unbiased = this.unbiased;
    const clearColor = toClearTuple(this.clearColor, this.clearAlpha, renderer);
    if (this.renderToScreen) {
      const float = Boolean(renderer.native.capabilities.floatRenderTargets);
      this.#screenScratch = ensureLinearTarget(
        this.#screenScratch,
        readBuffer.width,
        readBuffer.height,
        { float },
      );
      this.#temporal.render(
        renderer.native,
        this.scene.native,
        this.camera.native,
        this.#screenScratch,
        this.sampleLevel,
        clearColor,
      );
      presentToScreen(renderer, this.#screenScratch);
      return;
    }
    this.#temporal.render(
      renderer.native,
      this.scene.native,
      this.camera.native,
      readBuffer.native,
      this.sampleLevel,
      clearColor,
    );
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#screenScratch?.dispose();
    this.#screenScratch = undefined;
    this.#temporal.dispose();
    super.dispose();
  }
}
