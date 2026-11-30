import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { rasterizeGaussianSplats } from "../src/gaussian-raster.js";
const cloud = {
  positions: new Float32Array([0, 0, 0.5, 0, 0, -0.5]),
  covariances: new Float32Array([
    0.1, 0.08, 0, 0.1, 0, 0.1, 0.1, 0.08, 0, 0.1, 0, 0.1,
  ]),
  colors: new Uint8Array([0, 0, 255, 255, 255, 0, 0, 128]),
};
it("projects tilted ellipses, respects depth conventions and blends in linear light", () => {
  const image = rasterizeGaussianSplats(cloud, new Matrix4(), 31, 31);
  const at = (x: number, y: number) =>
    image.data.slice(4 * (31 * y + x), 4 * (31 * y + x) + 4);
  expect([...at(15, 15)]).toEqual([188, 0, 187, 255]);
  expect(at(20, 20)[3]).toBeGreaterThan(at(20, 10)[3]);
  expect(at(0, 30)[3]).toBe(0);
  const gpu = rasterizeGaussianSplats(cloud, new Matrix4(), 31, 31, {
    depthRange: "zero-to-one",
  });
  expect([...gpu.data.slice(480 * 4, 480 * 4 + 4)]).toEqual([0, 0, 255, 255]);
});
it("rejects inconsistent streams and excess working storage", () => {
  expect(() =>
    rasterizeGaussianSplats(
      { ...cloud, colors: new Uint8Array() },
      new Matrix4(),
      1,
      1,
    ),
  ).toThrow();
  expect(() =>
    rasterizeGaussianSplats(cloud, new Matrix4(), 32, 32, { maximumBytes: 1 }),
  ).toThrow();
});

it("composites the nearer splat last under reversed depth", () => {
  const matrix = new Matrix4();
  matrix.elements[10] = -0.5;
  matrix.elements[14] = 0.5;
  const image = rasterizeGaussianSplats(cloud, matrix, 31, 31, {
    depthRange: "reversed-zero-to-one",
  });
  expect([...image.data.slice(480 * 4, 480 * 4 + 4)]).toEqual([
    188, 0, 187, 255,
  ]);
});
