import {
  cos,
  float,
  fract,
  sin,
  uv,
  vec2,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";
import type { TslDisplaySampleInput } from "./boxBlur.js";

/** Configuration options for {@link hashBlur}. */
export interface HashBlurOptions {
  readonly repeats?: number;
  readonly uv?: TslNode;
}

/**
 * Evaluates a stochastic golden-angle hash blur over a coordinate sampler or
 * direct TSL color expression.
 */
export function hashBlur(
  inputNode: TslDisplaySampleInput,
  blurAmount: TslInput = 0.01,
  options: HashBlurOptions = {},
): TslNode {
  if (typeof inputNode !== "function") return inputNode;
  const repeats = Math.max(1, Math.min(16, Math.floor(options.repeats ?? 8)));
  const baseUv = options.uv ?? uv();
  const radius = float(blurAmount);
  const seed = fract(sin(baseUv.dot(vec2(12.9898, 78.233))).mul(43758.5453));
  let sum: TslNode | null = null;
  for (let i = 0; i < repeats; i++) {
    const frac = (i + 0.5) / repeats;
    const angle = seed.add(i * 2.399963229728653).mul(Math.PI * 2);
    const offset = vec2(cos(angle), sin(angle)).mul(
      radius.mul(Math.sqrt(frac)),
    );
    const sample = inputNode(baseUv.add(offset));
    sum = sum ? sum.add(sample) : sample;
  }
  return sum!.div(float(repeats));
}
