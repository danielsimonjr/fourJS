import { expect, it } from "vitest";
import { kelvinToLinearRGB, type ColorRGB } from "../src/index.js";

it("maps warm and cool light temperatures into linear RGB", () => {
  const out: ColorRGB = [0, 0, 0];
  expect(kelvinToLinearRGB(1000, out)).toBe(out);
  expect(out[0]).toBe(1);
  expect(out[1]).toBeCloseTo(0.05767, 4);
  expect(out[2]).toBe(0);
  expect(kelvinToLinearRGB(0)).toEqual(out);
  expect(kelvinToLinearRGB(6500)[2]).toBeGreaterThan(0.9);
  const cold = kelvinToLinearRGB(40000);
  expect(cold[0]).toBeLessThan(cold[1]);
  expect(cold[2]).toBe(1);
  expect(kelvinToLinearRGB(Infinity)).toEqual(cold);
});
