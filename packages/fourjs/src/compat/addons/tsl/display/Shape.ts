import {
  float,
  length,
  max,
  smoothstep,
  uv,
  vec2,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Generates an antialiased circular mask centered at `(0.5, 0.5)` in UV space.
 */
export function circle(
  uvNode: TslNode = uv(),
  radius: TslInput = 0.5,
  feather: TslInput = 0.01,
): TslNode {
  const dist = length(uvNode.sub(vec2(0.5, 0.5)));
  const r = float(radius);
  const f = max(float(feather), 1e-4);
  return float(1).sub(smoothstep(r.sub(f), r, dist));
}
