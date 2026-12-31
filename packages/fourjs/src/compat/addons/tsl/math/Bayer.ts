import {
  float,
  floor,
  mod,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

function bayer2(pos: TslNode): TslNode {
  const x = floor(mod(pos.x, 2));
  const y = floor(mod(pos.y, 2));
  return mod(x.mul(2).add(y.mul(3)), 4).div(4);
}

/**
 * Evaluates a normalized 4x4 ordered Bayer matrix threshold in `[0, 15/16]`
 * for integer screen-space coordinates `position`.
 */
export function bayer16(position: TslNode): TslNode {
  const fine = bayer2(position);
  const coarse = bayer2(floor(position.div(2)));
  return fine.add(coarse.div(4));
}

/**
 * Quantizes `value` to `levels` discrete steps using a 4x4 ordered Bayer
 * dither threshold evaluated at `position`.
 */
export function bayerDither(
  value: TslInput,
  position: TslNode,
  levels: TslInput = 255,
): TslNode {
  const threshold = bayer16(position);
  return floor(float(value).mul(levels).add(threshold)).div(levels);
}
