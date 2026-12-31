import { float, type TslInput, type TslNode } from "../../../tsl.js";
import { snoise } from "../math/curlNoise.js";

/**
 * Binds an analytic two-octave noise expression over `input` scaled by `scale`.
 */
export function bindAnalyticNoise(
  input: TslNode,
  scale: TslInput = 1,
): TslNode {
  const s = float(scale);
  const p = input.mul(s);
  const base = snoise(p);
  const detail = snoise(p.mul(2)).mul(0.5);
  return base.add(detail).mul(0.5).add(0.5);
}
