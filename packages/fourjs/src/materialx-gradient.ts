/*! Native implementation of MaterialX gradient noise for tree bark. MaterialX is licensed under Apache-2.0. The accompanying LICENSE-MaterialX contains its notice and license. */
function rotate(bits: number, k: number): number {
  return (bits << k) | (bits >>> (32 - k));
}
/** MaterialX uses the final stage of lookup3 for its three-integer lattice hash. */
function hash(x: number, y: number, z: number): number {
  const seed = 0xdeadbeef + 25;
  let a = seed + x,
    b = seed + y,
    c = seed + z;
  c = (c ^ b) - rotate(b, 14);
  a = (a ^ c) - rotate(c, 11);
  b = (b ^ a) - rotate(a, 25);
  c = (c ^ b) - rotate(b, 16);
  a = (a ^ c) - rotate(c, 4);
  b = (b ^ a) - rotate(a, 14);
  return (c ^ b) - rotate(b, 24);
}
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}
/** Evaluates MaterialX 3D gradient noise with its lookup3 lattice hash and quintic fade. */
export function materialXGradientNoise(
  x: number,
  y: number,
  z: number,
): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  const fx = x - ix,
    fy = y - iy,
    fz = z - iz;
  const sx = fade(fx),
    sy = fade(fy),
    sz = fade(fz);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const a = k & 1,
      b = (k >>> 1) & 1,
      c = k >>> 2;
    const h = hash(ix + a, iy + b, iz + c) & 15;
    const u = h < 8 ? fx - a : fy - b;
    const v = h < 4 ? fy - b : h === 12 || h === 14 ? fx - a : fz - c;
    const g = (h & 1 ? -u : u) + (h & 2 ? -v : v);
    sum += g * (a ? sx : 1 - sx) * (b ? sy : 1 - sy) * (c ? sz : 1 - sz);
  }
  return 0.982 * sum;
}
