import { Module } from "./Module.js";

/** Additive brightness offset grading module. */
export class BrightnessModule extends Module {
  constructor(initial: { brightness?: number } = {}) {
    super("brightness", "Brightness", { brightness: 0 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const b = Number(this.params.brightness ?? 0);
    return [rgb[0] + b, rgb[1] + b, rgb[2] + b];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
