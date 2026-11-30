import { expect, it } from "vitest";
import {
  hslToRGB,
  rgbToHSL,
  parseColorRGB,
  type ColorRGB,
} from "../src/index.js";

it("converts normalized RGB to HSL and back in place", () => {
  const out: ColorRGB = [0, 0, 0];
  for (const rgb of [
    [0, 0, 0],
    [1, 1, 1],
    [1, 0.5, 0],
    [0.9, 0.6, 0.8],
    [0.2, 0.8, 0.4],
    [0.1, 0.2, 0.8],
  ] as const) {
    hslToRGB(rgbToHSL(rgb, out), out);
    rgb.forEach((v, i) => expect(out[i]).toBeCloseTo(v, 12));
  }
  expect(hslToRGB([-0.5, 2, 0.5], out)).toEqual([0, 1, 1]);
  expect(rgbToHSL([0.25, 0.25, 0.25], out)).toEqual([0, 0, 0.25]);
});
it("accepts CSS hue angles in degrees, gradians, radians and turns", () => {
  for (const hue of ["180deg", "200GRAD", Math.PI + "rad", "-0.5turn", "180"])
    expect(parseColorRGB("hsl(" + hue + " 100% 50%)")).toEqual([0, 1, 1]);
  expect(() => parseColorRGB("hsl(1degdeg 100% 50%)")).toThrow();
});
