import { float, uv, type TslNode } from "../../../tsl.js";
import type { TslDisplaySampleInput } from "./boxBlur.js";

/** Configuration options for {@link motionBlur}. */
export interface TslMotionBlurOptions {
  readonly numSamples?: number;
  readonly uv?: TslNode;
}

/**
 * Evaluates a directional velocity-guided motion blur over a coordinate sampler
 * or direct TSL color expression.
 */
export function motionBlur(
  inputColor: TslDisplaySampleInput,
  velocity: TslNode,
  options: TslMotionBlurOptions = {},
): TslNode {
  if (typeof inputColor !== "function") return inputColor;
  const samples = Math.max(
    2,
    Math.min(16, Math.floor(options.numSamples ?? 8)),
  );
  const baseUv = options.uv ?? uv();
  let sum: TslNode | null = null;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1) - 0.5;
    const sample = inputColor(baseUv.add(velocity.mul(t)));
    sum = sum ? sum.add(sample) : sample;
  }
  return sum!.div(float(samples));
}
