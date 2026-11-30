import { BufferGeometry } from "@fourjs/geometry";

/** Splits native line pairs where Three's interpolated lineDistance crosses a dash boundary. */
export function threeLineDashes(
  source: BufferGeometry,
  indices: ArrayLike<number>,
  dash: readonly [number, number, number],
): BufferGeometry | undefined {
  const distances = source.getAttribute("lineDistance");
  const [on, off, scale] = dash;
  if (!distances || !off || !scale) return;
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    uvs1: number[] = [];
  const period = on + off;
  let remaining = 1_000_000;
  function vertex(a: number, b: number, t: number) {
    function sample(
      src: Float32Array | undefined,
      dst: number[],
      width: number,
    ) {
      if (src)
        for (let c = 0; c < width; c++) {
          const value = src[a * width + c];
          dst.push(value + t * (src[b * width + c] - value));
        }
    }
    sample(source.positions, positions, 3);
    sample(source.colors, colors, 4);
    sample(source.uvs, uvs, 2);
    sample(source.uvs1, uvs1, 2);
  }
  for (let i = 0; i < indices.length; i += 2) {
    const a = indices[i],
      b = indices[i + 1],
      from = distances.getX(a) * scale,
      to = distances.getX(b) * scale;
    const lo = Math.min(from, to),
      hi = Math.max(from, to),
      first = Math.floor(lo / period),
      last = Math.floor(hi / period);
    remaining -= last - first + 1;
    if (
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(last) ||
      remaining < 0
    )
      throw new RangeError("Three dashed line exceeds subdivision limit.");
    for (let k = first; k <= last; k++) {
      const cell = to < from ? last - (k - first) : k;
      const low = Math.max(lo, cell * period),
        high = Math.min(hi, cell * period + on);
      if (high < low || (high === low && from !== to)) continue;
      const start = from === to ? 0 : (low - from) / (to - from),
        end = from === to ? 1 : (high - from) / (to - from);
      vertex(a, b, Math.min(start, end));
      vertex(a, b, Math.max(start, end));
    }
  }
  return new BufferGeometry({
    mode: "lines",
    positions: Float32Array.from(positions),
    colors: source.colors ? Float32Array.from(colors) : undefined,
    uvs: source.uvs ? Float32Array.from(uvs) : undefined,
    uvs1: source.uvs1 ? Float32Array.from(uvs1) : undefined,
  });
}
