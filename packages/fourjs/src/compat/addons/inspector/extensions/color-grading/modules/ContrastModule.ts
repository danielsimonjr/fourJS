import { Module } from "./Module.js";

/** Pivot-centered contrast scaling grading module. */
export class ContrastModule extends Module {
  constructor(initial: { contrast?: number; pivot?: number } = {}) {
    super("contrast", "Contrast", { contrast: 1, pivot: 0.5 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const contrast = Number(this.params.contrast ?? 1);
    const pivot = Number(this.params.pivot ?? 0.5);
    const bias = pivot * (1 - contrast);
    return [
      rgb[0] * contrast + bias,
      rgb[1] * contrast + bias,
      rgb[2] * contrast + bias,
    ];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
