import { kelvinToLinearRGB } from "@fourjs/math";
import type { Color } from "../../basic.js";

/** Set `target` color from a blackbody color temperature in Kelvin (1,000–40,000 K) via native {@link kelvinToLinearRGB}. */
export function setKelvin(target: Color, kelvin: number): Color {
  const [r, g, b] = kelvinToLinearRGB(kelvin);
  return target.setRGB(r, g, b);
}
