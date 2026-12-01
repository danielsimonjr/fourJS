/*! Native implementation of MaterialX gradient noise. MaterialX is licensed under Apache-2.0. The accompanying LICENSE-MaterialX contains its notice and license. */
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const rotate = (x: number, n: number) => (x << n) | (x >>> (32 - n));
function gradientHash(ix: number, iy: number, iz: number) {
  const init = 0xdeadbeef + 25;
  let a = init + ix,
    b = init + iy,
    c = init + iz;
  c = (c ^ b) - rotate(b, 14);
  a = (a ^ c) - rotate(c, 11);
  b = (b ^ a) - rotate(a, 25);
  c = (c ^ b) - rotate(b, 16);
  a = (a ^ c) - rotate(c, 4);
  b = (b ^ a) - rotate(a, 14);
  c = (c ^ b) - rotate(b, 24);
  return c & 15;
}

// Neighboring texels frequently sample the same lattice cell. Each entry
// stores its eight corner directions in x/y/z traversal order.
const cells = 2048;
function createCellCache() {
  return {
    cellX: new Float64Array(cells).fill(NaN),
    cellY: new Float64Array(cells),
    cellZ: new Float64Array(cells),
    directions: new Uint8Array(cells * 8),
  };
}
let cache: ReturnType<typeof createCellCache> | undefined;
function cellDirections(
  { cellX, cellY, cellZ, directions }: ReturnType<typeof createCellCache>,
  x: number,
  y: number,
  z: number,
) {
  const slot = (x + y * 67 + z * 419) & (cells - 1);
  const offset = slot * 8;
  if (cellX[slot] !== x || cellY[slot] !== y || cellZ[slot] !== z) {
    cellX[slot] = x;
    cellY[slot] = y;
    cellZ[slot] = z;
    for (let k = 0; k < 8; k++)
      directions[offset + k] = gradientHash(
        x + (k & 1),
        y + ((k >> 1) & 1),
        z + (k >> 2),
      );
  }
  return offset;
}

// The hash selects one of the sixteen signed axis pairs in the MaterialX field.
const gx = [1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0, 1, 0, -1, 0],
  gy = [1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1],
  gz = [0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1, 0, 1, 0, -1];
function gradient(h: number, x: number, y: number, z: number) {
  return gx[h] * x + gy[h] * y + gz[h] * z;
}
/** Samples the three-dimensional MaterialX gradient field used by r187 procedural surfaces. */
export function materialXGradientNoise(x: number, y: number, z: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  x -= ix;
  y -= iy;
  z -= iz;
  const u = fade(x),
    v = fade(y),
    w = fade(z);
  cache ??= createCellCache();
  const offset = cellDirections(cache, ix, iy, iz);
  const { directions } = cache;
  const dx = x - 1,
    dy = y - 1,
    dz = z - 1,
    nu = 1 - u,
    nv = 1 - v,
    nw = 1 - w;
  return (
    (gradient(directions[offset], x, y, z) * nu * nv * nw +
      gradient(directions[offset + 1], dx, y, z) * u * nv * nw +
      gradient(directions[offset + 2], x, dy, z) * nu * v * nw +
      gradient(directions[offset + 3], dx, dy, z) * u * v * nw +
      gradient(directions[offset + 4], x, y, dz) * nu * nv * w +
      gradient(directions[offset + 5], dx, y, dz) * u * nv * w +
      gradient(directions[offset + 6], x, dy, dz) * nu * v * w +
      gradient(directions[offset + 7], dx, dy, dz) * u * v * w) *
    0.982
  );
}
