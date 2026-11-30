import { expect, it } from "vitest";
import { ToonMaterial, type MaterialTexture } from "../src/index.js";

it("retains diffuse inputs and invalidates the surface when its ramp changes", () => {
  const ramp = {} as MaterialTexture;
  const material = new ToonMaterial({
    gradientMap: ramp,
    baseColor: [1, 0, 0, 1],
  });
  expect(material.gradientMap).toBe(ramp);
  expect(material.baseColor).toEqual([1, 0, 0, 1]);
  const version = material.version;
  material.gradientMap = null;
  expect(material.gradientMap).toBeNull();
  expect(material.version).toBeGreaterThan(version);
  expect(new ToonMaterial().gradientMap).toBeNull();
});
