// Evaluate Bob Jenkins's lookup3 on integer words, independent of either shader emitter.
const rotate = (v, n) => (v << n) | (v >>> (32 - n));
export function latticeBits(words) {
  const seed = 0xdeadbeef + 4 * words.length + 13;
  const state = [0, 1, 2].map((i) => (seed + (words[i] ?? 0)) >>> 0);
  if (words.length === 4) {
    for (const [k, n] of [4, 6, 8, 16, 19, 4].entries()) {
      const i = k % 3,
        j = (i + 1) % 3,
        l = (i + 2) % 3;
      state[i] = ((state[i] - state[l]) ^ rotate(state[l], n)) >>> 0;
      state[l] = (state[l] + state[j]) >>> 0;
    }
    state[0] = (state[0] + words[3]) >>> 0;
  }
  for (const [k, n] of [14, 11, 25, 16, 4, 14, 24].entries()) {
    const i = (k + 2) % 3,
      j = (i + 2) % 3;
    state[i] = ((state[i] ^ state[j]) - rotate(state[j], n)) >>> 0;
  }
  return state[2];
}
export function cellHash(words) {
  return Math.fround(latticeBits(words) / 2 ** 32);
}
export function worleyReference(position, jitter, style, metric, width) {
  const dimensions = position.length,
    origin = position.map(Math.floor),
    frac = position.map((v, i) => v - origin[i]);
  const candidates = [];
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (const z of dimensions === 3 ? [-1, 0, 1] : [0]) {
        const offset = [x, y, z].slice(0, dimensions),
          cell = origin.map((v, i) => v + offset[i]);
        const feature = cell.map(
          (v, i) => offset[i] + 0.5 + jitter * (cellHash([...cell, i]) - 0.5),
        );
        const diff = feature.map((v, i) => v - frac[i]);
        const distance =
          metric === 2
            ? diff.reduce((sum, v) => sum + Math.abs(v), 0)
            : metric === 3
              ? Math.max(...diff.map(Math.abs))
              : diff.reduce((sum, v) => sum + v * v, 0);
        candidates.push({
          distance,
          cell: feature.map((v, i) => Math.floor(origin[i] + v)),
        });
      }
  candidates.sort((a, b) => a.distance - b.distance);
  if (style === 1) {
    const c = candidates[0].cell;
    return width === 1
      ? [cellHash(c)]
      : [0, 1, 2].map((i) => cellHash([...c, i]));
  }
  return candidates
    .slice(0, width)
    .map((c) => (metric === 0 ? Math.sqrt(c.distance) : c.distance));
}
// Sum the corner gradients with product weights, independent of both GPU implementations.
export function gradient(p, channel = 0) {
  const base = p.map(Math.floor),
    fraction = p.map((v, i) => v - base[i]);
  const fades = fraction.map((t) => t * t * t * (10 + t * (-15 + 6 * t)));
  let sum = 0;
  for (let corner = 0; corner < 2 ** p.length; corner++) {
    const bits = p.map((_, i) => (corner >> i) & 1);
    const d = fraction.map((x, i) => x - bits[i]);
    const mask = p.length === 2 ? 7 : 15;
    const h =
      (latticeBits(base.map((x, i) => x + bits[i])) >>> (8 * channel)) & mask;
    const a = p.length === 2 ? (h < 4 ? d[0] : d[1]) : h < 8 ? d[0] : d[1];
    const b =
      p.length === 2
        ? 2 * (h < 4 ? d[1] : d[0])
        : h < 4
          ? d[1]
          : h === 12 || h === 14
            ? d[0]
            : d[2];
    const weight = fades.reduce((w, f, i) => w * (bits[i] ? f : 1 - f), 1);
    sum += weight * ((h & 1 ? -a : a) + (h & 2 ? -b : b));
  }
  return sum * (p.length === 2 ? 0.6616 : 0.982);
}
export function perlinReference(p, width) {
  const channels = [gradient(p), gradient(p, 1), gradient(p, 2)];
  if (width === 4)
    channels.push(gradient(p.map((x, i) => x + [19, 73, 29][i])));
  return channels.slice(0, width);
}
export function fractalReference(point, width, octaves, lacunarity, diminish) {
  const p = [...point],
    shifted = p.map((x, i) => x + [19, 193, 17][i]);
  const sum = Array(width).fill(0);
  let amplitude = 1;
  for (let j = 0; j < octaves; j++) {
    for (let i = 0; i < width; i++)
      sum[i] +=
        amplitude *
        (i === 3 || (width === 2 && i === 1)
          ? gradient(shifted)
          : gradient(p, i));
    for (let i = 0; i < p.length; i++) {
      p[i] *= lacunarity;
      shifted[i] *= lacunarity;
    }
    amplitude *= diminish;
  }
  return sum;
}
export function cellReference(p, width) {
  const cell = p.map(Math.floor);
  return width === 1
    ? [cellHash(cell)]
    : [0, 1, 2].map((c) => cellHash([...cell, c]));
}
function rotatePoint(p, r) {
  const c = Math.cos(r),
    s = Math.sin(r);
  if (p.length === 2) return [c * p[0] + s * p[1], c * p[1] - s * p[0]];
  const n = [0.1, 1, 0].map((v) => v / Math.hypot(0.1, 1)),
    dot = p.reduce((sum, v, i) => sum + v * n[i], 0);
  return p.map(
    (v, i) =>
      v * c +
      (p[(i + 1) % 3] * n[(i + 2) % 3] - p[(i + 2) % 3] * n[(i + 1) % 3]) * s +
      n[i] * dot * (1 - c),
  );
}
export function unifiedReference(
  p,
  mode,
  {
    frequency,
    offset,
    jitter,
    minimum,
    maximum,
    clampOutput,
    octaves,
    lacunarity,
    diminish,
    style,
  },
) {
  const q = p.map((v, i) => v * frequency[i] + offset[i]);
  const angle = (Math.fround(jitter) - 1) * 90000,
    rotated = rotatePoint(q, (angle * Math.PI) / 180);
  let value;
  switch (mode) {
    case 0:
      value = 0.5 + 0.5 * gradient(rotated);
      break;
    case 1:
      value = cellReference(rotated, 1)[0];
      break;
    case 2:
      value = worleyReference(q, jitter, style, 0, 1)[0];
      break;
    case 3:
      value = fractalReference(
        p.length === 2 ? [...q, angle] : rotated,
        1,
        octaves,
        lacunarity,
        diminish,
      )[0];
      break;
  }
  const ranged = minimum + value * (maximum - minimum);
  return [clampOutput ? Math.min(maximum, Math.max(minimum, ranged)) : ranged];
}
