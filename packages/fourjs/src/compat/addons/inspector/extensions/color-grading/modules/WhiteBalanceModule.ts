import { Module } from "./Module.js";

/** Color temperature and green/magenta tint white-balance grading module. */
export class WhiteBalanceModule extends Module {
  constructor(initial: { temperature?: number; tint?: number } = {}) {
    super(
      "whiteBalance",
      "White Balance",
      { temperature: 0, tint: 0 },
      initial,
    );
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const temperature = Number(this.params.temperature ?? 0);
    const tint = Number(this.params.tint ?? 0);
    return [
      rgb[0] + temperature / 1000,
      rgb[1] - tint / 1000,
      rgb[2] - temperature / 1000,
    ];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
