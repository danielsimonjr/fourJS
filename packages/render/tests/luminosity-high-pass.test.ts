import { expect, it } from "vitest";
import { createLuminosityHighPassEffect as highPass } from "../src/luminosity-high-pass.js";
it("supports hard thresholds and transparent black defaults", () => {
  expect(highPass().uniforms).toEqual({
    threshold: 1,
    width: 1,
    fallback: [0, 0, 0, 0],
  });
  const fallback: [number, number, number, number] = [1, 0.2, 0, 0.4];
  const h = highPass(0.2, 0, fallback);
  fallback[0] = 0;
  expect(h.uniforms?.fallback).toEqual([1, 0.2, 0, 0.4]);
  expect(h.graph).toBe(highPass(0.5, 0).graph);
  expect(h.graph).not.toBe(highPass().graph);
  expect(highPass(-1, 2).graph).toBe(highPass().graph);
});
it("rejects invalid thresholds, widths and fallback channels", () => {
  for (const f of [
    () => highPass(NaN),
    () => highPass(1, NaN),
    () => highPass(1, -1),
    () => highPass(1, 1, [0, 0, 0, NaN]),
  ])
    expect(f).toThrow(RangeError);
});
