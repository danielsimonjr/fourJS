import { Matrix3, Vector2 } from "@fourjs/math";
import { expect, it } from "vitest";
import { mapTextureUv } from "../src/index.js";

it("applies affine transforms, independent sampler axes and optional row flipping in order", () => {
  const matrix = new Matrix3().set(2, 1, -1, 0, 4, 0, 0, 0, 1);
  const uv = new Vector2(0.25, 0.3),
    out = new Vector2();
  expect(
    mapTextureUv(
      { wrap: "repeat", wrapT: "mirrored-repeat" },
      uv,
      out,
      matrix,
      true,
    ),
  ).toBe(out);
  expect(out.x).toBeCloseTo(0.8);
  expect(out.y).toBeCloseTo(0.2);
  expect(uv.toArray()).toEqual([0.25, 0.3]);
  mapTextureUv({}, uv, uv, matrix);
  expect(uv.toArray()).toEqual([0, 1]);
});

it("keeps the mirrored coordinate continuous at the edges of positive and negative tiles", () => {
  const out = new Vector2();
  for (const [x, expected] of [
    [-3, 1],
    [-2, 0],
    [-1.25, 0.75],
    [-1, 1],
    [-0.25, 0.25],
    [0, 0],
    [1, 1],
    [2, 0],
    [3, 1],
    [3.2, 0.8],
  ]) {
    mapTextureUv(
      { wrapS: "mirrored-repeat", wrapT: "repeat" },
      { x, y: 3.25 },
      out,
    );
    expect(out.x).toBeCloseTo(expected);
    expect(out.y).toBe(0.25);
  }
});
