import { rgbToHSV, type ColorRGB } from "@fourjs/math";
import { hsvToRgbHdr } from "./hsv-hdr.js";
import { Module } from "./Module.js";

/** HSV hue rotation grading module preserving HDR luminance. */
export class HueModule extends Module {
  constructor(initial: { hue?: number } = {}) {
    super("hue", "Hue", { hue: 0 }, initial);
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const hue = Number(this.params.hue ?? 0);
    if (hue === 0) return [rgb[0], rgb[1], rgb[2]];
    const c: ColorRGB = [
      Math.max(0, rgb[0]),
      Math.max(0, rgb[1]),
      Math.max(0, rgb[2]),
    ];
    rgbToHSV(c, c);
    c[0] += hue / 360;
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
