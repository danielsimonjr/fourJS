import { improvedNoise } from "@fourjs/math";

/** Improved Perlin noise on the reference permutation lattice. */
export class ImprovedNoise {
  noise(x: number, y: number, z: number): number {
    return improvedNoise(x, y, z);
  }
}
