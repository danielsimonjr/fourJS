import { float, uv, vec2, type TslNode } from "../../../tsl.js";
import type { TslDisplaySampleInput } from "./boxBlur.js";

/** Configuration options for {@link radialBlur}. */
export interface RadialBlurOptions {
  readonly count?: number;
  readonly weight?: number;
  readonly center?: TslNode;
  readonly uv?: TslNode;
}

/**
 * Evaluates a radial zoom blur converging toward `options.center` (default `(0.5, 0.5)`).
 */
export function radialBlur(
  inputNode: TslDisplaySampleInput,
  options: RadialBlurOptions = {},
): TslNode {
  if (typeof inputNode !== "function") return inputNode;
  const count = Math.max(1, Math.min(16, Math.floor(options.count ?? 6)));
  const weight = options.weight ?? 0.25;
  const center = options.center ?? vec2(0.5, 0.5);
  const baseUv = options.uv ?? uv();
  const delta = baseUv.sub(center).mul(weight / count);
  let sum: TslNode | null = null;
  for (let i = 0; i < count; i++) {
    const sample = inputNode(baseUv.sub(delta.mul(i)));
    sum = sum ? sum.add(sample) : sample;
  }
  return sum!.div(float(count));
}
