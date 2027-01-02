import { rgbToHSV, type ColorRGB } from "@fourjs/math";
import { hsvToRgbHdr } from "./hsv-hdr.js";
import { Module } from "./Module.js";

/** HSV saturation multiplier grading module. */
export class SaturationModule extends Module {
  constructor(initial: { saturation?: number } = {}) {
    super("saturation", "Saturation", { saturation: 1 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const saturation = Number(this.params.saturation ?? 1);
    if (saturation === 1) return [rgb[0], rgb[1], rgb[2]];
    const c: ColorRGB = [
      Math.max(0, rgb[0]),
      Math.max(0, rgb[1]),
      Math.max(0, rgb[2]),
    ];
    rgbToHSV(c, c);
    c[1] *= saturation;
    hsvToRgbHdr(c);
    return [c[0], c[1], c[2]];
  }

  override reset(): void {
    super.reset();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
