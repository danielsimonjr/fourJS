import {
  abs,
  exp,
  float,
  max,
  mix,
  saturate,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration options for {@link depthAwareBlend}. */
export interface DepthAwareBlendOptions {
  readonly threshold?: TslInput;
  readonly strength?: TslInput;
}

/**
 * Blends two color expressions while suppressing bleeding across large depth
 * discontinuities via an exponential depth-difference edge weight.
 */
export function depthAwareBlend(
  frontColor: TslNode,
  backColor: TslNode,
  frontDepth: TslInput,
  backDepth: TslInput,
  options: DepthAwareBlendOptions = {},
): TslNode {
  const threshold = max(float(options.threshold ?? 0.05), 1e-4);
  const strength = saturate(float(options.strength ?? 0.5));
  const depthDiff = abs(float(frontDepth).sub(float(backDepth)));
  const weight = exp(depthDiff.div(threshold).negate()).mul(strength);
  return mix(frontColor, backColor, saturate(weight));
}
