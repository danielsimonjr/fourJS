import { Color } from "three";
import { ColorConverter } from "three/addons/math/ColorConverter.js";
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

it("matches r187 HSV conversion across hue wraps and clamped components", () => {
  const color = new Color();
  const rgb: ColorRGB = [0, 0, 0];
  const hsv: ColorRGB = [0, 0, 0];
  for (const h of [-1.1, 0, 0.19, 0.5, 0.71, 2.3]) {
    for (const s of [-0.1, 0.6, 1.2]) {
      for (const v of [0, 0.37, 1.1]) {
        ColorConverter.setHSV(color, h, s, v);
        hsvToRGB([h, s, v], rgb);
        color
          .toArray()
          .forEach((channel, i) => expect(rgb[i]).toBeCloseTo(channel, 12));
        // The reference declarations type the output as HSL, but r187 writes v.
        const ref = { h: 0, s: 0, l: 0, v: NaN };
        ColorConverter.getHSV(color, ref);
        rgbToHSV(rgb, hsv);
        [ref.h, ref.s, ref.v].forEach((channel, i) =>
          expect(hsv[i]).toBeCloseTo(channel, 12),
        );
      }
    }
  }
});
