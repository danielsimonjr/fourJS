import { hsvToRGB, rgbToHSV, type ColorRGB } from "@fourjs/math";
import { Module } from "./Module.js";

/** Combined exposure stop scaling and hue shift grading module. */
export class ExposureHueModule extends Module {
  constructor(initial: { exposure?: number; hue?: number } = {}) {
    super("exposureHue", "Exposure & Hue", { exposure: 0, hue: 0 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const factor = 2 ** Number(this.params.exposure ?? 0);
    const c: ColorRGB = [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
    const hue = Number(this.params.hue ?? 0);
    if (hue !== 0) {
      c[0] = Math.max(0, c[0]);
      c[1] = Math.max(0, c[1]);
      c[2] = Math.max(0, c[2]);
      rgbToHSV(c, c);
      const v = c[2];
      c[0] += hue / 360;
      hsvToRGB(c, c);
      if (v > 1) {
        c[0] *= v;
        c[1] *= v;
        c[2] *= v;
      }
    }
    return [c[0], c[1], c[2]];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
