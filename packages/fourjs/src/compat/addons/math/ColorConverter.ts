import { hsvToRGB, rgbToHSV } from "@fourjs/math";
import type { Color } from "../../basic.js";

/** HSV conversion in the color's working RGB space. Hue is measured in turns. */
export class ColorConverter {
  static setHSV<C extends Color>(color: C, h: number, s: number, v: number): C {
    color.setRGB(...hsvToRGB([h, s, v], [0, 0, 0]));
    return color;
  }
  static getHSV<T extends { h: number; s: number; v: number }>(
    color: Color,
    target: T,
  ): T {
    [target.h, target.s, target.v] = rgbToHSV(color.native, [0, 0, 0]);
    return target;
  }
}
