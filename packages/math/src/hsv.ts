import type { ColorRGB } from "./color.js";

/** Hue in turns, saturation and value, all expressed in the input RGB space. */
export type ColorHSV = [hue: number, saturation: number, value: number];

/** Writes normalized RGB from HSV. Hue wraps and saturation and value clamp to [0, 1]. */
export function hsvToRGB(
  [h, s, v]: Readonly<ColorHSV>,
  out: ColorRGB,
): ColorRGB {
  const hue = (h - Math.floor(h)) * 6;
  const value = Math.min(1, Math.max(0, v));
  const chroma = value * Math.min(1, Math.max(0, s));
  // The three triangular channel ramps are two sectors apart.
  for (let i = 0; i < 3; i++) {
    const phase = (hue + 5 - 2 * i) % 6;
    out[i] = value - chroma * Math.max(0, Math.min(phase, 4 - phase, 1));
  }
  return out;
}

/** Writes HSV for normalized RGB, using zero hue on the grayscale axis. Supports in-place conversion. */
export function rgbToHSV(
  [r, g, b]: Readonly<ColorRGB>,
  out: ColorHSV,
): ColorHSV {
  const value = Math.max(r, g, b);
  const chroma = value - Math.min(r, g, b);
  let sector = 0;
  if (chroma !== 0) {
    if (value === r) sector = (g - b) / chroma;
    else if (value === g) sector = 2 + (b - r) / chroma;
    else sector = 4 + (r - g) / chroma;
  }
  out[0] = (sector < 0 ? sector + 6 : sector) / 6;
  out[1] = value === 0 ? 0 : chroma / value;
  out[2] = value;
  return out;
}
