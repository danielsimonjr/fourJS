import { expect, it } from "vitest";
import {
  createConvolutionEffect,
  createDirectionalBlurEffect,
  createGaussianKernel,
} from "../src/convolution.js";
it("centers odd and even kernels and shares graphs across weight sets and axes", () => {
  const weights = new Float32Array([-1, 2]);
  const e = createConvolutionEffect(weights);
  weights[1] = 0;
  expect(e.uniforms).toEqual({
    weight0: -1,
    weight1: 2,
    increment: [1 / 512, 0],
  });
  expect(e.graph).toBe(createConvolutionEffect([0, 1], [0, -1]).graph);
  expect(createDirectionalBlurEffect("horizontal").graph).toBe(
    createDirectionalBlurEffect("vertical").graph,
  );
  expect(createConvolutionEffect([1]).graph.nodes.length).toBeLessThanOrEqual(
    8,
  );
  expect(() => createConvolutionEffect(new Float32Array(204))).not.toThrow();
});
it("normalizes symmetric Gaussian weights over three sigma up to 25 taps", () => {
  for (const [sigma, length] of [
    [1, 7],
    [1.1, 9],
    [10, 25],
    [Number.MIN_VALUE, 3],
  ]) {
    const k = createGaussianKernel(sigma);
    expect(k).toHaveLength(length);
    expect(k).toEqual([...k].reverse());
    expect(k.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  }
});
it("rejects invalid weights, image increments, axes and sigmas", () => {
  for (const f of [
    () => createConvolutionEffect([]),
    () => createConvolutionEffect(new Float32Array(205)),
    () => createConvolutionEffect([NaN]),
    () => createConvolutionEffect([1], [Infinity, 0]),
    () => createDirectionalBlurEffect("z" as "vertical"),
    () => createGaussianKernel(0),
    () => createGaussianKernel(Infinity),
  ])
    expect(f).toThrow(RangeError);
});
