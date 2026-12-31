import {
  createConvolutionEffect,
  createGaussianBloomPasses,
  createGaussianKernel,
  type GraphEffect,
} from "@fourjs/render";
import { BloomBase, bloomSurface } from "./bloom-base.js";
import {
  effectDestination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Full-resolution separable Gaussian glow, weighted by the blurred image's alpha. */
export class BloomPass extends BloomBase {
  readonly renderTargetY: PassTarget;
  readonly combineUniforms: { strength: { value: number } };
  readonly #sigma: number;
  readonly #shortKernel?: readonly [GraphEffect, GraphEffect];

  constructor(strength = 1, kernelSize = 25, sigma = 4) {
    if (
      !Number.isFinite(strength) ||
      !Number.isInteger(kernelSize) ||
      kernelSize < 1 ||
      kernelSize > 25 ||
      kernelSize % 2 === 0
    )
      throw new RangeError(
        "Expected finite strength and an odd kernel size from 1 to 25.",
      );
    const gaussian = createGaussianKernel(sigma);
    super();
    this.#sigma = sigma;
    this.combineUniforms = { strength: { value: strength } };
    this.renderTargetY = bloomSurface();
    if (kernelSize < gaussian.length) {
      const offset = (gaussian.length - kernelSize) / 2;
      const taps = gaussian.slice(offset, offset + kernelSize);
      const total = taps.reduce((sum, value) => sum + value, 0);
      const weights = taps.map((value) => value / total);
      this.#shortKernel = [
        createConvolutionEffect(weights, [1 / 512, 0]),
        createConvolutionEffect(weights, [0, 1 / 512]),
      ];
    }
  }

  /** The horizontal surface is safe to reuse after the vertical draw completes. */
  get renderTargetX() {
    return this.composite;
  }

  override setSize(width: number, height: number) {
    super.setSize(width, height);
    if (
      width !== this.renderTargetY.width ||
      height !== this.renderTargetY.height
    )
      this.renderTargetY.setSize(width, height);
  }

  protected override draw(
    renderer: PassRenderer,
    source: PassTarget,
    target: PassTarget | null,
  ) {
    if (
      this.renderTargetX.native.disposed ||
      this.renderTargetY.native.disposed
    )
      throw new Error("Bloom scratch surfaces are disposed.");
    const passes = createGaussianBloomPasses({
      source: source.native,
      horizontal: this.renderTargetX.native,
      vertical: this.renderTargetY.native,
      target: target?.native ?? null,
      strength: this.combineUniforms.strength.value,
      sigma: this.#sigma,
    });
    const output = effectDestination(renderer, target);
    for (const [i, pass] of passes.entries()) {
      const effect = this.#shortKernel?.[i];
      output.renderEffect(effect ? { ...pass, effect } : pass);
    }
  }

  override dispose() {
    this.renderTargetY.dispose();
    super.dispose();
  }
}
