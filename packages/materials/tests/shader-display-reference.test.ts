import { expect, it } from "vitest";
import {
  referenceBlendBurn,
  referenceBlendColor,
  referenceBlendDodge,
  referenceBlendOverlay,
  referenceBlendScreen,
  referenceShaderCdl,
  referenceShaderGrayscale,
  referenceShaderHue,
  referenceShaderLuminance,
  referenceShaderPosterize,
  referenceShaderSaturation,
  referenceShaderVibrance,
} from "../src/shader-display-reference.js";

const base: [number, number, number] = [0.2, 0.5, 0.8];
const blend: [number, number, number] = [0.9, 0.8, 0.7];
const dodgeBlend: [number, number, number] = [0.2, 0.1, 0.3];
const rgb: [number, number, number] = [0.35, 0.6, 0.2];
const weights: [number, number, number] = [0.2, 0.3, 0.5];

function expectChannels(
  actual: readonly number[],
  expected: readonly number[],
): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, index) => {
    expect(actual[index]).toBeCloseTo(value, 12);
  });
}

it("matches closed-form blend formulas at representative RGB inputs", () => {
  expectChannels(referenceBlendBurn(base, blend), [
    1 - (1 - 0.2) / 0.9,
    1 - (1 - 0.5) / 0.8,
    1 - (1 - 0.8) / 0.7,
  ]);
  expect(referenceBlendBurn([0.4, 0.2, 1], [0, 1, 0.5])[0]).toBe(0);
  expectChannels(referenceBlendDodge(base, dodgeBlend), [
    Math.min(0.2 / 0.8, 1),
    Math.min(0.5 / 0.9, 1),
    Math.min(0.8 / 0.7, 1),
  ]);
  expectChannels(referenceBlendScreen(base, dodgeBlend), [
    1 - 0.8 * 0.8,
    1 - 0.5 * 0.9,
    1 - 0.2 * 0.7,
  ]);
  expectChannels(referenceBlendOverlay(base, dodgeBlend), [
    2 * 0.2 * 0.2,
    1 - 2 * 0.5 * 0.9,
    1 - 2 * 0.2 * 0.7,
  ]);
  const top: [number, number, number, number] = [0.4, 0.1, 0.6, 0.25];
  const outAlpha = 0.25 + 0.5 * 0.75;
  expectChannels(referenceBlendColor([0.2, 0.5, 0.8, 0.5], top), [
    (0.4 * 0.25 + 0.2 * 0.5 * 0.75) / outAlpha,
    (0.1 * 0.25 + 0.5 * 0.5 * 0.75) / outAlpha,
    (0.6 * 0.25 + 0.8 * 0.5 * 0.75) / outAlpha,
    outAlpha,
  ]);
  expect(referenceBlendColor([0.2, 0.3, 0.4, 0], [0.5, 0.6, 0.7, 0])).toEqual([
    0, 0, 0, 0,
  ]);
});

it("matches closed-form grading formulas used by the display fixtures", () => {
  expect(referenceShaderLuminance(rgb, weights)).toBe(0.35);
  expect(referenceShaderGrayscale(rgb, weights)).toBe(0.35);
  expectChannels(referenceShaderSaturation(rgb, 1.4, weights), [
    0.35,
    0.35 + (0.6 - 0.35) * 1.4,
    0.35 + (0.2 - 0.35) * 1.4,
  ]);
  const average = (0.35 + 0.6 + 0.2) / 3;
  const weight = (0.6 - average) * 0.5 * -3;
  expectChannels(referenceShaderVibrance(rgb, 0.5), [
    0.35 * (1 - weight) + 0.6 * weight,
    0.6 * (1 - weight) + 0.6 * weight,
    0.2 * (1 - weight) + 0.6 * weight,
  ]);
  const k = 0.57735;
  const cosine = Math.cos(0.4);
  const sine = Math.sin(0.4);
  const dotK = k * (0.35 + 0.6 + 0.2);
  const cross = [k * (0.2 - 0.6), k * (0.35 - 0.2), k * (0.6 - 0.35)];
  const axis = k * dotK * (1 - cosine);
  expectChannels(
    referenceShaderHue(rgb, 0.4),
    [0, 1, 2].map((index) =>
      Math.max(0, rgb[index] * cosine + cross[index] * sine + axis),
    ),
  );
  expect(referenceShaderPosterize(0.47, 3)).toBe(1 / 3);
  expect(referenceShaderPosterize(-0.2, 4)).toBe(-0.25);
  const rgba: [number, number, number, number] = [0.35, 0.6, 0.2, 0.625];
  const biased = [0.35 * 1.5 - 0.25, 0.6 * 0.75 + 0.125, 0.2];
  const powered = [biased[0] ** 1.5, biased[1] ** 2, biased[2] ** 0.5];
  const luma = 0.35;
  expectChannels(
    referenceShaderCdl(rgba, {
      slope: [1.5, 0.75, 1],
      offset: [-0.25, 0.125, 0],
      power: [1.5, 2, 0.5],
      saturation: 1.4,
      coefficients: weights,
    }),
    [
      luma + (powered[0] - luma) * 1.4,
      luma + (powered[1] - luma) * 1.4,
      luma + (powered[2] - luma) * 1.4,
      0.625,
    ],
  );
  const skipped = referenceShaderCdl([0.1, 0.6, 0.2, 1], {
    slope: [1, 1, 1],
    offset: [-0.25, 0, 0],
    power: [2, 1, 1],
    saturation: 1,
    coefficients: weights,
  });
  const skippedLuma = referenceShaderLuminance([0.1, 0.6, 0.2], weights);
  expect(skipped[0]).toBeCloseTo(skippedLuma + (0 - skippedLuma) * 1, 12);
  expect(skipped[3]).toBe(1);
});
