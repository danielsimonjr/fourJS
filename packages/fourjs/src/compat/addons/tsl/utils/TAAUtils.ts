import {
  abs,
  clamp,
  float,
  max,
  saturate,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/** Generates `count` centered 2D Halton(2, 3) subpixel jitter offsets in `[-0.5, 0.5]`. */
export function computeHaltonOffsets(count = 16): Array<[number, number]> {
  const n = Math.max(1, Math.floor(count));
  const offsets: Array<[number, number]> = [];
  for (let i = 1; i <= n; i++) {
    offsets.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5]);
  }
  return offsets;
}

/** Clamps a history RGB sample inside the current neighborhood AABB `[minColor, maxColor]`. */
export function clipAABB(
  color: TslNode,
  minColor: TslNode,
  maxColor: TslNode,
): TslNode {
  return clamp(color, minColor, maxColor);
}

/** Reduces temporal history weight when luminance diverges between current and previous frames. */
export function flickerReduction(
  currentLuma: TslInput,
  historyLuma: TslInput,
  weight: TslInput = 0.9,
): TslNode {
  const diff = abs(float(currentLuma).sub(historyLuma));
  const denom = max(float(currentLuma).add(historyLuma), 1e-4);
  const damping = float(1).sub(saturate(diff.div(denom)));
  return clamp(float(weight).mul(damping), 0, 1);
}

/** Normalizes and clamps the current-frame depth value into `[0, 1]`. */
export function sampleCurrentDepth(depth: TslInput): TslNode {
  return saturate(float(depth));
}

/** Normalizes and clamps the previous-frame depth value into `[0, 1]`. */
export function samplePreviousDepth(depth: TslInput): TslNode {
  return saturate(float(depth));
}
