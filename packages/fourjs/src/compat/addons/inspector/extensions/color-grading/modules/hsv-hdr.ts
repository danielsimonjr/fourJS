import { hsvToRGB, type ColorRGB } from "@fourjs/math";

/** Converts HSV in place and restores values above the normalized RGB range. */
export function hsvToRgbHdr(color: ColorRGB): void {
  const value = color[2];
  hsvToRGB(color, color);
  if (value > 1) {
    color[0] *= value;
    color[1] *= value;
    color[2] *= value;
  }
}
