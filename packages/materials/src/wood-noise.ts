const rotate = (x: number, n: number) => (x << n) | (x >>> (32 - n));
function lattice(x: number, y: number, z: number, planar: boolean) {
  const seed = 0xdeadbeef + (planar ? 8 : 12) + 13;
  let a = seed + x,
    b = seed + y,
    c = seed + z;
  c = (c ^ b) - rotate(b, 14);
  a = (a ^ c) - rotate(c, 11);
  b = (b ^ a) - rotate(a, 25);
  c = (c ^ b) - rotate(b, 16);
  a = (a ^ c) - rotate(c, 4);
  b = (b ^ a) - rotate(a, 14);
  return ((c ^ b) - rotate(b, 24)) >>> 0;
}
const fade = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
/** MaterialX gradient noise. Channels select distinct bytes from each lattice hash. */
export function woodNoise(
  x: number,
  y: number,
  z: number,
  channel = 0,
  planar = false,
) {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Z = Math.floor(z);
  const u = fade(x - X),
    v = fade(y - Y),
    w = fade(z - Z);
  let sum = 0;
  for (let k = 0; k < (planar ? 1 : 2); k++)
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        const h =
          (lattice(X + i, Y + j, Z + k, planar) >>> (channel * 8)) &
          (planar ? 7 : 15);
        const dx = x - X - i,
          dy = y - Y - j,
          dz = z - Z - k;
        const a = h < (planar ? 4 : 8) ? dx : dy;
        const b = planar
          ? 2 * (h < 4 ? dy : dx)
          : h < 4
            ? dy
            : h === 12 || h === 14
              ? dx
              : dz;
        const gradient = (h & 1 ? -a : a) + (h & 2 ? -b : b);
        sum +=
          gradient *
          (i ? u : 1 - u) *
          (j ? v : 1 - v) *
          (planar ? 1 : k ? w : 1 - w);
      }
  return sum * (planar ? 0.6616 : 0.982);
}
const fract = (x: number) => x - Math.floor(x);
const f = Math.fround;
/** Smoothed distance to jittered cells in the 27-neighbor volume used for the wood pores. */
export function woodCells(x: number, y: number) {
  const X = Math.floor(x),
    Y = Math.floor(y);
  let weighted = 0,
    total = 0;
  for (let k = -1; k <= 1; k++)
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        let a = fract(f((X + i) * f(0.1031))),
          b = fract(f((Y + j) * f(0.103))),
          c = fract(f(k * f(0.0973)));
        const dot = f(
          f(f(a * f(b + 33.33)) + f(b * f(c + 33.33))) + f(c * f(a + 33.33)),
        );
        a = f(a + dot);
        b = f(b + dot);
        c = f(c + dot);
        const dx = i - fract(x) + fract(f(f(a + b) * c)),
          dy = j - fract(y) + fract(f(f(a + c) * b)),
          dz = k + fract(f(f(b + c) * a));
        const d2 = dx * dx + dy * dy + dz * dz,
          w = Math.exp(-4 * d2);
        weighted += Math.sqrt(d2) * w;
        total += w;
      }
  const t = Math.max(0, Math.min(1, weighted / total));
  return t * t * (3 - 2 * t);
}
