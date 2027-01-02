import { parseCubeLut, sampleCubeLut, type CubeLut } from "@fourjs/assets";
import { Module } from "./Module.js";

/** Imported Adobe `.cube` 3D LUT blending module backed by `@fourjs/assets`. */
export class ImportedCubeModule extends Module {
  #parsed: CubeLut | null = null;
  #cachedSource = "";

  constructor(initial: { cube?: string; weight?: number } = {}) {
    super("cube", "Imported CUBE", { cube: "", weight: 1 }, initial);
    this.#syncTable();
  }

  #syncTable(): void {
    const source = typeof this.params.cube === "string" ? this.params.cube : "";
    if (source === this.#cachedSource) return;
    const parsed = source.trim().length > 0 ? parseCubeLut(source) : null;
    this.#parsed = parsed;
    this.#cachedSource = source;
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    this.#syncTable();
    if (!this.#parsed) return [rgb[0], rgb[1], rgb[2]];
    const weight = Math.max(0, Math.min(1, Number(this.params.weight ?? 1)));
    if (weight === 0) return [rgb[0], rgb[1], rgb[2]];
    const sampled = new Float32Array(3);
    sampleCubeLut(this.#parsed, rgb, sampled);
    return [
      rgb[0] + (sampled[0] - rgb[0]) * weight,
      rgb[1] + (sampled[1] - rgb[1]) * weight,
      rgb[2] + (sampled[2] - rgb[2]) * weight,
    ];
  }

  override reset(): void {
    super.reset();
    this.#syncTable();
  }

  override updateUI(): void {
    this.#syncTable();
    super.updateUI();
  }
}
