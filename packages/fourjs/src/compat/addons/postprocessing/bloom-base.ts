import { HalfFloatType } from "../../constants.js";
import { checkRaster } from "../../image-utils.js";
import { WebGLRenderTarget } from "../../render-target.js";
import {
  Pass,
  type PassRenderer,
  type PassTarget,
  destination,
  drawEffect,
  checkBuffers,
} from "./Pass.js";

/** Linear full-resolution staging surface. Allocation on the device is lazy. */
export function bloomSurface() {
  return new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
  });
}

/** Bloom passes normally publish to the current read buffer without swapping.
 * Stage composition in a scratch surface so a draw never samples its own output. */
export abstract class BloomBase extends Pass {
  override needsSwap = false;
  readonly #composite = bloomSurface();

  protected get composite() {
    return this.#composite;
  }

  override setSize(width: number, height: number) {
    this.assertLive();
    checkRaster(width, height, 8);
    if (width !== this.composite.width || height !== this.composite.height)
      this.composite.setSize(width, height);
  }

  protected abstract draw(
    renderer: PassRenderer,
    source: PassTarget,
    target: PassTarget | null,
  ): void;

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    const output = destination(
      this,
      this.needsSwap ? writeBuffer : this.composite,
    );
    checkBuffers(renderer, readBuffer, output);
    if (!renderer.native.capabilities.floatRenderTargets)
      throw new Error("Bloom requires half-float render targets.");
    this.setSize(readBuffer.width, readBuffer.height);
    this.draw(renderer, readBuffer, output);
    if (output === this.composite)
      drawEffect(renderer, output, readBuffer, { kind: "copy" });
  }

  override dispose() {
    this.composite.dispose();
    super.dispose();
  }
}
