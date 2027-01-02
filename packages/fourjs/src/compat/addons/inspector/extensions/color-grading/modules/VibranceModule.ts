import { rgbToHSV, type ColorRGB } from "@fourjs/math";
import { hsvToRgbHdr } from "./hsv-hdr.js";
import { Module } from "./Module.js";

/** Adaptive low-saturation vibrance grading module. */
export class VibranceModule extends Module {
  constructor(initial: { vibrance?: number } = {}) {
    super("vibrance", "Vibrance", { vibrance: 0 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const vibrance = Number(this.params.vibrance ?? 0);
    if (vibrance === 0) return [rgb[0], rgb[1], rgb[2]];
    const c: ColorRGB = [
      Math.max(0, rgb[0]),
      Math.max(0, rgb[1]),
      Math.max(0, rgb[2]),
    ];
    rgbToHSV(c, c);
    c[1] += (vibrance > 0 ? 1 - c[1] : c[1]) * vibrance * 0.5;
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
