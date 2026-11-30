import { srgbToLinearRGB, type ColorRGB } from "./color.js";

/**
 * Approximates the linear RGB of a light with a given correlated color
 * temperature, clamped to 1,000–40,000 Kelvin. Uses Tanner Helland's
 * logarithmic and power fits to sRGB before decoding to linear light.
 */
export function kelvinToLinearRGB(
  kelvin: number,
  out: ColorRGB = [0, 0, 0],
): ColorRGB {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  const red = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const green =
    t <= 66
      ? 99.4708025861 * Math.log(t) - 161.1195681661
      : 288.1221695283 * (t - 60) ** -0.0755148492;
  const blue =
    t >= 66
      ? 255
      : t <= 19
        ? 0
        : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  out[0] = Math.min(255, Math.max(0, red)) / 255;
  out[1] = Math.min(255, Math.max(0, green)) / 255;
  out[2] = Math.min(255, Math.max(0, blue)) / 255;
  return srgbToLinearRGB(out, out);
}
