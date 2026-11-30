import { expect, it } from "vitest";
import {
  createHeightNormalEffect,
  createImageEdgeEffect,
  type ImageEdgeFilter,
} from "../src/index.js";

it("reuses each edge graph while deriving the offsets from each source", () => {
  const sobel = createImageEdgeEffect("sobel", 24, 12);
  const resized = createImageEdgeEffect("sobel", 8, 4);
  const freiChen = createImageEdgeEffect("frei-chen", 8, 4);
  expect(resized.graph).toBe(sobel.graph);
  expect(freiChen.graph).not.toBe(sobel.graph);
  expect(sobel.uniforms).toEqual({ texel: [1 / 24, 1 / 12] });
  expect(resized.uniforms).toEqual({ texel: [1 / 8, 1 / 4] });
  expect(freiChen.uniforms).toEqual(resized.uniforms);
});

it("rejects unknown kernels and invalid source dimensions", () => {
  expect(() => createImageEdgeEffect("other" as ImageEdgeFilter, 1, 1)).toThrow(
    RangeError,
  );
  for (const invalid of [0, -1, 1.5, Infinity, NaN]) {
    expect(() => createImageEdgeEffect("sobel", invalid, 1)).toThrow(
      RangeError,
    );
    expect(() => createImageEdgeEffect("frei-chen", 1, invalid)).toThrow(
      RangeError,
    );
  }
});

it("scales normal-map offsets per axis on resize and validates height", () => {
  const effect = createHeightNormalEffect(10, 4);
  expect(effect.graph).toBe(createHeightNormalEffect(2, 2, -0.5).graph);
  expect(effect.uniforms).toEqual({ texel: [0.1, 0.25], normalZ: 0.05 });
  expect(() => createHeightNormalEffect(0, 4)).toThrow();
  expect(() => createHeightNormalEffect(5, 5, NaN)).toThrow();
});
