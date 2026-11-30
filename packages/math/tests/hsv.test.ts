import { expect, it } from "vitest";
import { hsvToRGB, rgbToHSV, type ColorRGB } from "../src/index.js";

it("maps the six hue sectors to primary and secondary colors", () => {
  const wheel: ColorRGB[] = [
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 1, 1],
    [0, 0, 1],
    [1, 0, 1],
  ];
  wheel.forEach((rgb, i) => {
    const out: ColorRGB = [i / 6, 1, 1];
    expect(hsvToRGB(out, out)).toEqual(rgb);
    expect(rgbToHSV(out, out)).toEqual([i / 6, 1, 1]);
  });
});
it("wraps hue, clamps HSV bounds and preserves intermediate RGB levels in place", () => {
  const out: ColorRGB = [0, 0, 0];
  expect(hsvToRGB([-0.25, 2, 2], out)).toEqual([0.5, 0, 1]);
  expect(hsvToRGB([3, -1, 0.5], out)).toEqual([0.5, 0.5, 0.5]);
  expect(hsvToRGB([0, 1, -2], out)).toEqual([0, 0, 0]);
  expect(rgbToHSV(out, out)).toEqual([0, 0, 0]);
  for (const rgb of [
    [0.7, 0.2, 0.4],
    [0.1, 0.8, 0.5],
    [0.2, 0.4, 0.9],
    [0.4, 0.4, 0.4],
  ] as const) {
    hsvToRGB(rgbToHSV(rgb, out), out);
    rgb.forEach((v, i) => expect(out[i]).toBeCloseTo(v, 12));
  }
});
