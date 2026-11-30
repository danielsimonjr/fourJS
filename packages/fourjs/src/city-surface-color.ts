import { srgbToLinear, type ColorRGB } from "@fourjs/math";
const colors = new Map<number, ColorRGB>();
/** Resolves a packed sRGB city palette swatch in native linear color space. */
export function rgb(hex: number): ColorRGB {
  let c = colors.get(hex);
  if (!c) {
    c = [
      srgbToLinear(((hex >>> 16) & 255) / 255),
      srgbToLinear(((hex >>> 8) & 255) / 255),
      srgbToLinear((hex & 255) / 255),
    ];
    colors.set(hex, c);
  }
  return c;
}
/** Blends two linear palette colors. */
export const mix = (a: ColorRGB, b: ColorRGB, t: number): ColorRGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** Scales the linear intensity of a swatch. */
export const scale = (a: ColorRGB, t: number): ColorRGB => [
  a[0] * t,
  a[1] * t,
  a[2] * t,
];
/** Constrains a surface mask to unit coverage. */
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** Evaluates a cubic smoothstep, supporting reversed edges for inverted masks. */
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
