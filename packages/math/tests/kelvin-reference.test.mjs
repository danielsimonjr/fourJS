import { Color } from "three";
import { setKelvin } from "three/addons/utils/ColorUtils.js";
import { expect, it } from "vitest";
import { kelvinToLinearRGB } from "../src/index.js";

it("matches r187 linear output on both sides of each Kelvin branch and clamp", () => {
  for (const k of [
    0, 1000, 1899, 1900, 1901, 6500, 6599, 6600, 6601, 10000, 40000, 41000,
  ]) {
    const expected = setKelvin(new Color(), k).toArray();
    const actual = kelvinToLinearRGB(k);
    expected.forEach((channel, index) =>
      expect(actual[index]).toBeCloseTo(channel, 9),
    );
  }
});
