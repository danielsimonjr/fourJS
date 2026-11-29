import { MathUtils } from "./math-utils.js";

// Ken Perlin’s reference permutation for improved noise.
const reference = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140,
  36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234,
  75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32, 57, 177, 33, 88, 237,
  149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175, 74, 165, 71, 134, 139, 48,
  27, 166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105,
  92, 41, 55, 46, 245, 40, 244, 102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73,
  209, 76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86,
  164, 100, 109, 198, 173, 186, 3, 64, 52, 217, 226, 250, 124, 123, 5, 202, 38,
  147, 118, 126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58, 17, 182, 189,
  28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101,
  155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232,
  178, 185, 112, 104, 218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12,
  191, 179, 162, 241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31,
  181, 199, 106, 157, 184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254,
  138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215,
  61, 156, 180,
];

/** Samples Ken Perlin's periodic 3D improved gradient noise. */
export function improvedNoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  x -= ix;
  y -= iy;
  z -= iz;
  const u = MathUtils.smootherstep(x, 0, 1),
    v = MathUtils.smootherstep(y, 0, 1),
    w = MathUtils.smootherstep(z, 0, 1);
  let sum = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const hash =
          reference[
            (reference[(reference[(ix + dx) & 255] + iy + dy) & 255] +
              iz +
              dz) &
              255
          ] & 15;
        const gx = x - dx,
          gy = y - dy,
          gz = z - dz;
        const first = hash < 8 ? gx : gy,
          second = hash < 4 ? gy : hash === 12 || hash === 14 ? gx : gz;
        const dot = (hash & 1 ? -first : first) + (hash & 2 ? -second : second);
        sum += dot * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
      }
  return sum;
}

const gradients3 = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];
const gradients4 = Array.from({ length: 32 }, (_, i) => {
  const zero = i >> 3,
    result = [0, 0, 0, 0];
  let sign = 4;
  for (let axis = 0; axis < 4; axis++)
    if (axis !== zero) {
      result[axis] = i & sign ? -1 : 1;
      sign >>= 1;
    }
  return result;
});
/** Continuous simplex gradient noise in two, three and four dimensions. The default field is reproducible.
 * Supply a seeded random function returning values in [0,1) to construct another field.
 */
export class SimplexNoise {
  readonly #hash = new Uint8Array(256);
  readonly #position = new Float64Array(4);
  readonly #lattice = new Float64Array(4);
  readonly #rank = new Uint8Array(4);
  readonly #distance = new Float64Array(4);
  constructor(random?: () => number) {
    if (!random) {
      this.#hash.set(reference);
      return;
    }
    for (let i = 0; i < 256; i++) {
      const n = random();
      if (!(n >= 0 && n < 1))
        throw new RangeError(
          "Noise random source must return values in [0,1).",
        );
      this.#hash[i] = Math.floor(n * 256);
    }
  }
  /** Samples a plane, for example a height field. */
  sample2(x: number, y: number): number {
    return this.#sample(2, x, y, 0, 0);
  }
  /** Samples a volume. */
  sample3(x: number, y: number, z: number): number {
    return this.#sample(3, x, y, z, 0);
  }
  /** Samples a four-dimensional field, for example a volume evolving over time. */
  sample4(x: number, y: number, z: number, w: number): number {
    return this.#sample(4, x, y, z, w);
  }

  #sample(n: 2 | 3 | 4, x: number, y: number, z: number, w: number): number {
    const p = this.#position,
      lattice = this.#lattice,
      rank = this.#rank,
      distance = this.#distance;
    p[0] = x;
    p[1] = y;
    p[2] = z;
    p[3] = w;
    rank.fill(0);
    const root = Math.sqrt(n + 1),
      skew = (root - 1) / n,
      unskew = (1 - 1 / root) / n;
    const shift = (x + y + z + w) * skew;
    let latticeSum = 0;
    for (let i = 0; i < n; i++) {
      lattice[i] = Math.floor(p[i] + shift);
      latticeSum += lattice[i];
    }
    for (let i = 0; i < n; i++)
      p[i] = p[i] - (lattice[i] - latticeSum * unskew);
    // Each successive vertex increments the axes in descending displacement order.
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (p[i] > p[j]) rank[i]++;
        else rank[j]++;
      }
    let value = 0;
    for (let vertex = 0; vertex <= n; vertex++) {
      let hash = 0,
        radius = n === 2 ? 0.5 : 0.6;
      for (let i = n - 1; i >= 0; i--) {
        const step = rank[i] >= n - vertex ? 1 : 0;
        hash = this.#hash[(lattice[i] + step + hash) & 255];
        distance[i] = p[i] - step + vertex * unskew;
        radius -= distance[i] * distance[i];
      }
      if (radius <= 0) continue;
      const gradient = n === 4 ? gradients4[hash % 32] : gradients3[hash % 12];
      let dot = 0;
      for (let i = 0; i < n; i++) dot += distance[i] * gradient[i];
      value += radius ** 4 * dot;
    }
    return value * (n === 2 ? 70 : n === 3 ? 32 : 27);
  }
}
