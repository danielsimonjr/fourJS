import {
  float,
  length,
  smoothstep,
  uv,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Return a radial mask centered at the middle of the UV range. */
export function circle(
  scale: TslInput = 1,
  softness: TslInput = 0.5,
  coord: TslNode = uv(),
): TslNode {
  const outer = float(scale);
  const distance = length(coord.sub(0.5)).mul(2);
  const width = outer.mul(softness);
  const softEdge = width.greaterThan(0);
  const fraction = outer.sub(distance).div(softEdge.select(width, 1));
  const feathered = smoothstep(0, 1, fraction);
  const hard = distance.lessThan(outer).select(1, 0);
  return softEdge.select(feathered, hard);
}
