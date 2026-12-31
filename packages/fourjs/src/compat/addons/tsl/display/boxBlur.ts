import { float, uv, vec2, type TslNode } from "../../../tsl.js";

/** Sampler callback or direct TSL color expression accepted by TSL blur helpers. */
export type TslDisplaySampleInput = TslNode | ((coord: TslNode) => TslNode);

/** Configuration options for {@link boxBlur}. */
export interface BoxBlurOptions {
  readonly size?: number;
  readonly separation?: number;
  readonly texelSize?: readonly [number, number];
  readonly uv?: TslNode;
}

/**
 * Evaluates a square `(2 * size + 1)^2` box blur kernel in TSL.
 * When given a coordinate sampler function, samples every kernel tap; when
 * given a direct color expression, returns the normalized expression directly.
 */
export function boxBlur(
  inputNode: TslDisplaySampleInput,
  options: BoxBlurOptions = {},
): TslNode {
  if (typeof inputNode !== "function") return inputNode;
  const radius = Math.max(1, Math.min(3, Math.floor(options.size ?? 1)));
  const separation = options.separation ?? 1;
  const [tx, ty] = options.texelSize ?? [1 / 512, 1 / 512];
  const baseUv = options.uv ?? uv();
  let sum: TslNode | null = null;
  let taps = 0;
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const sample = inputNode(
        baseUv.add(vec2(x * separation * tx, y * separation * ty)),
      );
      sum = sum ? sum.add(sample) : sample;
      taps++;
    }
  }
  return sum!.div(float(taps));
}
