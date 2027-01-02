import { rgbToHSV, type ColorRGB } from "@fourjs/math";
import { hsvToRgbHdr } from "./hsv-hdr.js";
import { Module } from "./Module.js";

/** Combined HSV saturation and vibrance grading module. */
export class SatVibranceModule extends Module {
  constructor(initial: { saturation?: number; vibrance?: number } = {}) {
    super(
      "satVibrance",
      "Saturation & Vibrance",
      { saturation: 1, vibrance: 0 },
      initial,
    );
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const saturation = Number(this.params.saturation ?? 1);
    const vibrance = Number(this.params.vibrance ?? 0);
    if (saturation === 1 && vibrance === 0) return [rgb[0], rgb[1], rgb[2]];
    const c: ColorRGB = [
      Math.max(0, rgb[0]),
      Math.max(0, rgb[1]),
      Math.max(0, rgb[2]),
    ];
    rgbToHSV(c, c);
    if (saturation !== 1) c[1] *= saturation;
    if (vibrance !== 0) {
      c[1] += (vibrance > 0 ? 1 - c[1] : c[1]) * vibrance * 0.5;
    }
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
