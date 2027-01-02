import { Module } from "./Module.js";

/** Grading output configuration card (LUT size, exposure, and export parameters). */
export class OutputModule extends Module {
  constructor(
    initial: { exposure?: number; lutSize?: number; toneMapping?: string } = {},
  ) {
    super(
      "output",
      "Output",
      { exposure: 1, lutSize: 16, toneMapping: "none" },
      initial,
    );
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    return [rgb[0], rgb[1], rgb[2]];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
