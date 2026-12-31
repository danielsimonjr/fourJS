import { createCopyEffect } from "@fourjs/render";
import { HalfFloatType } from "../../constants.js";
import { checkRaster } from "../../image-utils.js";
import { WebGLRenderTarget } from "../../render-target.js";
import {
  Pass,
  drawEffect,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

function checkSize(target: PassTarget, width: number, height: number) {
  if (
    !(target instanceof WebGLRenderTarget) ||
    target.native.disposed ||
    target.layers ||
    target.depthTexture ||
    "isWebGLCubeRenderTarget" in target
  )
    throw new TypeError(
      "SavePass needs a live 2D target without a sampled depth attachment.",
    );
  const { format, samples } = target.native;
  if (samples !== 1 && samples !== 4)
    throw new RangeError("Unsupported save target sample count.");
  checkRaster(width, height, samples * (format === "rgba16float" ? 8 : 4));
}

/** Snapshot the current frame to a separate texture while leaving the pass chain in place. */
export class SavePass extends Pass {
  override needsSwap = false;
  readonly renderTarget: PassTarget;
  readonly #owned: boolean;
  readonly uniforms = {
    tDiffuse: { value: null as PassTarget["texture"] | null },
    opacity: { value: 1 },
  };

  constructor(renderTarget?: PassTarget) {
    super();
    if (renderTarget)
      checkSize(renderTarget, renderTarget.width, renderTarget.height);
    this.renderTarget =
      renderTarget ??
      new WebGLRenderTarget(1, 1, {
        type: HalfFloatType,
        depthBuffer: false,
      });
    this.#owned = renderTarget == null;
  }

  override setSize(width: number, height: number) {
    this.assertLive();
    const target = this.renderTarget;
    checkSize(target, width, height);
    if (width !== target.width || height !== target.height)
      target.setSize(width, height);
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    const target = this.renderTarget;
    // A later pass can overwrite either composer buffer, even if this pass never swaps.
    if (target.native === writeBuffer.native)
      throw new Error(
        "SavePass needs a snapshot separate from the composer write buffer.",
      );
    checkSize(target, target.width, target.height);
    const { floatRenderTargets, maxTextureSize, maxSamples } =
      renderer.native.capabilities;
    if (target.native.format === "rgba16float" && !floatRenderTargets)
      throw new Error("Choose an unsigned-byte save target on this device.");
    if (
      (maxTextureSize > 0 &&
        Math.max(target.width, target.height) > maxTextureSize) ||
      target.native.samples > (maxSamples ?? 4)
    )
      throw new RangeError("Save target exceeds device limits.");
    drawEffect(
      renderer,
      readBuffer,
      target,
      createCopyEffect(this.uniforms.opacity.value),
    );
    this.uniforms.tDiffuse.value = readBuffer.texture;
  }

  override dispose() {
    this.uniforms.tDiffuse.value = null;
    if (this.#owned) this.renderTarget.dispose();
    super.dispose();
  }
}
