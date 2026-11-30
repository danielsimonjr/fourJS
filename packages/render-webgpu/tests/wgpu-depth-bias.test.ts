import { expect, it } from "vitest";
import { biasKey, biasState, polygonBias } from "../src/wgpu-depth-bias.js";

it("keeps the base pipeline for zero offset, lines, points and depthless draws", () => {
  const offset = { factor: 1.5, units: 0 };
  for (const topology of ["line-list", "point-list"])
    expect(polygonBias(offset, topology, "depth24plus")).toBeUndefined();
  expect(polygonBias(offset, "triangle-list", null)).toBeUndefined();
  expect(
    polygonBias({ factor: 0, units: 0 }, "triangle-list", "depth24plus"),
  ).toBeUndefined();
  expect(
    polygonBias(undefined, "triangle-list", "depth24plus"),
  ).toBeUndefined();
  expect(polygonBias(offset, "triangle-list", "depth24plus")).toBe(offset);
  expect(biasKey(undefined)).toBe("");
  expect(biasState(undefined)).toBeUndefined();
});
it("keeps independently varying slopes and units and reverses both with depth", () => {
  const offset = { factor: 2.5, units: -4 };
  expect(biasState(offset)).toEqual({
    depthBias: -4,
    depthBiasSlopeScale: 2.5,
  });
  expect(biasState(offset, true)).toEqual({
    depthBias: 4,
    depthBiasSlopeScale: -2.5,
  });
  expect(biasState({ factor: 0, units: -2147483648 }, true)?.depthBias).toBe(
    2147483647,
  );
  expect(biasKey(offset)).not.toBe(biasKey({ ...offset, factor: 1.5 }));
  expect(biasKey(offset)).not.toBe(biasKey({ ...offset, units: 4 }));
  expect(
    polygonBias({ factor: 0, units: 4 }, "triangle-list", "depth32float"),
  ).toBeDefined();
});
