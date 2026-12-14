/** Smallest normal binary64 value. Subnormal squares lose significant bits. */
const MIN_NORMAL = 2 ** -1022;

/** Same rounding as dot / sqrt(lengthSq * lengthSq) in the ordinary range.
 * Outside it, rescale each vector independently before taking products. */
export function vectorAngle(
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  w: number,
): number {
  const a = x * x + y * y + z * z,
    b = u * u + v * v + w * w;
  let product = a * b;
  if (!(
    a >= MIN_NORMAL &&
    b >= MIN_NORMAL &&
    product >= MIN_NORMAL &&
    product < Infinity
  )) {
    const s = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    const t = Math.max(Math.abs(u), Math.abs(v), Math.abs(w));
    if (s === 0 || t === 0) return Math.PI / 2;
    x /= s;
    y /= s;
    z /= s;
    u /= t;
    v /= t;
    w /= t;
    product = (x * x + y * y + z * z) * (u * u + v * v + w * w);
  }
  return Math.acos(
    Math.max(-1, Math.min(1, (x * u + y * v + z * w) / Math.sqrt(product))),
  );
}
