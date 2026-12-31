import {
  abs,
  exp,
  float,
  max,
  uv,
  vec2,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";
import type { TslDisplaySampleInput } from "./boxBlur.js";

/** Depth sampler callback or scalar depth TSL input. */
export type TslDepthSampleInput = TslInput | ((coord: TslNode) => TslNode);

/** Configuration options for {@link depthAwareBlur}. */
export interface DepthAwareBlurOptions {
  readonly radius?: number;
  readonly depthThreshold?: TslInput;
  readonly texelSize?: readonly [number, number];
  readonly uv?: TslNode;
}

/**
 * Evaluates a bilateral depth-aware blur that preserves sharp silhouette edges.
 */
export function depthAwareBlur(
  inputNode: TslDisplaySampleInput,
  depthNode: TslDepthSampleInput,
  options: DepthAwareBlurOptions = {},
): TslNode {
  if (typeof inputNode !== "function") return inputNode;
  const radius = Math.max(1, Math.min(3, Math.floor(options.radius ?? 1)));
  const [tx, ty] = options.texelSize ?? [1 / 512, 1 / 512];
  const baseUv = options.uv ?? uv();
  const threshold = max(float(options.depthThreshold ?? 0.05), 1e-4);
  const centerDepth =
    typeof depthNode === "function" ? depthNode(baseUv) : float(depthNode);

  let weightedSum: TslNode | null = null;
  let weightTotal: TslNode = float(0);
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const coord = baseUv.add(vec2(x * tx, y * ty));
      const tapColor = inputNode(coord);
      const tapDepth =
        typeof depthNode === "function" ? depthNode(coord) : centerDepth;
      const spatial = Math.exp(-(x * x + y * y) / (2 * radius * radius));
      const range = exp(abs(tapDepth.sub(centerDepth)).div(threshold).negate());
      const w = range.mul(spatial);
      weightedSum = weightedSum
        ? weightedSum.add(tapColor.mul(w))
        : tapColor.mul(w);
      weightTotal = weightTotal.add(w);
    }
  }
  return weightedSum!.div(max(weightTotal, 1e-5));
}
