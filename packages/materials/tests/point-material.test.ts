import { expect, it } from "vitest";
import { PointMaterial } from "../src/index.js";

it("starts with one perspective-attenuated pixel and accepts finite nonnegative sizes", () => {
  const material = new PointMaterial();
  expect([
    material.size,
    material.sizeAttenuation,
    material.side,
    material.unlit,
  ]).toEqual([1, true, "double", true]);
  material.size = 0;
  for (const invalid of [-1, Infinity, NaN])
    expect(() => {
      material.size = invalid;
    }).toThrow(RangeError);
  expect(material.size).toBe(0);
  material.dispose();
});

it("preserves authored color, opacity cutout and fixed size", () => {
  const material = new PointMaterial({
    size: 8,
    sizeAttenuation: false,
    baseColor: [0.2, 0.4, 0.6, 0.8],
    alphaCutoff: 0.5,
    vertexColors: true,
  });
  expect(material.baseColor).toEqual([0.2, 0.4, 0.6, 0.8]);
  expect([
    material.size,
    material.sizeAttenuation,
    material.alphaCutoff,
    material.vertexColors,
  ]).toEqual([8, false, 0.5, true]);
  material.dispose();
});
