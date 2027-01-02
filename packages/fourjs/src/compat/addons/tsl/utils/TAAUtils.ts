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
  if (!Number.isFinite(count))
    throw new RangeError("Halton offset count must be finite.");
  const n = Math.max(0, Math.floor(count));
  const offsets: Array<[number, number]> = [];
  for (let i = 1; i <= n; i++) {
    offsets.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5]);
  }
  return offsets;
}
