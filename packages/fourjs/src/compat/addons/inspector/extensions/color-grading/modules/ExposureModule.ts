import { Module } from "./Module.js";

/** Stop-based exposure multiplier (`2^exposure`) grading module. */
export class ExposureModule extends Module {
  constructor(initial: { exposure?: number } = {}) {
    super("exposure", "Exposure", { exposure: 0 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const factor = 2 ** Number(this.params.exposure ?? 0);
    return [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
