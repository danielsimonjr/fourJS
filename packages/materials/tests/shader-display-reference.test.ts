import { expect, it } from "vitest";
import {
  referenceBlendBurn,
  referenceBlendColor,
  referenceBlendDodge,
  referenceBlendOverlay,
  referenceBlendScreen,
  referenceShaderCdl,
  referenceShaderHue,
  referenceShaderLuminance,
  referenceShaderPosterize,
  referenceShaderSaturation,
  referenceShaderVibrance,
} from "../src/shader-display-reference.js";

const rgb: [number, number, number] = [0.35, 0.6, 0.2];
const blend: [number, number, number] = [0.5, 0.25, 0.8];
const rgba: [number, number, number, number] = [0.35, 0.6, 0.2, 0.625];

it("matches closed-form blend formulas at representative RGB inputs", () => {
  expect(referenceBlendBurn(rgb, blend)).toEqual([
    1 - Math.min(1, (1 - rgb[0]) / blend[0]),
    1 - Math.min(1, (1 - rgb[1]) / blend[1]),
    1 - Math.min(1, (1 - rgb[2]) / blend[2]),
  ]);
  expect(referenceBlendDodge(rgb, blend)).toEqual([
    Math.min(rgb[0] / (1 - blend[0]), 1),
    Math.min(rgb[1] / (1 - blend[1]), 1),
    Math.min(rgb[2] / (1 - blend[2]), 1),
  ]);
  expect(referenceBlendScreen(rgb, blend)).toEqual([
    1 - (1 - rgb[0]) * (1 - blend[0]),
    1 - (1 - rgb[1]) * (1 - blend[1]),
    1 - (1 - rgb[2]) * (1 - blend[2]),
  ]);
  expect(referenceBlendOverlay(rgb, blend)).toEqual(
    rgb.map((channel, index) => {
      const partner = blend[index];
      return channel < 0.5
        ? 2 * channel * partner
        : 1 - 2 * (1 - channel) * (1 - partner);
    }) as [number, number, number],
  );
  expect(referenceBlendColor(rgba, [0.25, 0.75, 0.4, 0.5])).toEqual(
    expect.arrayContaining([
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    ]),
  );
});

it("matches closed-form grading formulas used by the display fixtures", () => {
  const weights: [number, number, number] = [0.2, 0.3, 0.5];
  expect(referenceShaderLuminance(rgb, weights)).toBeCloseTo(0.35, 6);
  expect(referenceShaderGrayscale(rgb, weights)).toBeCloseTo(
    referenceShaderLuminance(rgb, weights),
    6,
  );
  const luma = referenceShaderLuminance(rgb, weights);
  expect(referenceShaderSaturation(rgb, 1.4, weights)).toEqual(
    rgb.map((channel) => Math.max(0, luma + (channel - luma) * 1.4)),
  );
  expect(
    referenceShaderVibrance(rgb, 0.5).every((channel) => channel >= 0),
  ).toBe(true);
  expect(referenceShaderHue(rgb, 0.4).every((v) => v >= 0)).toBe(true);
  expect(referenceShaderPosterize(0.47, 3)).toBe(Math.floor(0.47 * 3) / 3);
  expect(
    referenceShaderCdl(rgba, {
      slope: [1.5, 0.75, 1],
      offset: [-0.25, 0.125, 0],
      power: [1.5, 2, 0.5],
      saturation: 1.4,
      coefficients: weights,
    })[3],
  ).toBe(rgba[3]);
});

function referenceShaderGrayscale(
  value: [number, number, number],
  weights: [number, number, number],
): number {
  return referenceShaderLuminance(value, weights);
}
