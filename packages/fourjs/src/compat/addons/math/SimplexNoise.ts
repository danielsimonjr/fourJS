import { SimplexNoise as NativeNoise } from "@fourjs/math";

/** An injected generator supplies the permutation. The no-argument form uses fourJS's deterministic lattice. */
export class SimplexNoise {
  readonly #field: NativeNoise;
  constructor(source?: { random(): number }) {
    this.#field = new NativeNoise(source && (() => source.random()));
  }
  noise(x: number, y: number): number {
    return this.#field.sample2(x, y);
  }
  noise3d(x: number, y: number, z: number): number {
    return this.#field.sample3(x, y, z);
  }
  noise4d(x: number, y: number, z: number, w: number): number {
    return this.#field.sample4(x, y, z, w);
  }
}
