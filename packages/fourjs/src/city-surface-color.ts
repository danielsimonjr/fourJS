import type { ColorRGB } from "@fourjs/math";
import { linearSwatchFromHex } from "./skyscraper-palette.js";
export { mix, times as scale } from "./skyscraper-palette.js";
const colors = /* @__PURE__ */ new Map<number, ColorRGB>();
/** Resolves a packed sRGB city palette swatch in native linear color space. */
export function rgb(hex: number): ColorRGB {
  let c = colors.get(hex);
  if (!c) {
    c = linearSwatchFromHex(hex);
    colors.set(hex, c);
  }
  return c;
}
/** Constrains a surface mask to unit coverage. */
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** Evaluates a cubic smoothstep, supporting reversed edges for inverted masks. */
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
