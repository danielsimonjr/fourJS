import { expect, it } from "vitest";
import {
  createColorifyEffect,
  createSepiaEffect,
  createTechnicolorEffect,
} from "../src/index.js";
it("shares graphs while retaining independent sepia amounts and tint values", () => {
  expect(createSepiaEffect().graph).toBe(createSepiaEffect(0).graph);
  expect(createSepiaEffect(0).uniforms).toEqual({ amount: 0 });
  const tint: [number, number, number] = [1, 0, 0];
  const effect = createColorifyEffect(tint);
  tint[0] = 0;
  expect(effect.graph).toBe(createColorifyEffect().graph);
  expect(effect.uniforms).toEqual({ tint: [1, 0, 0] });
  expect(createTechnicolorEffect().graph).toBe(createTechnicolorEffect().graph);
  expect(() => createSepiaEffect(Infinity)).toThrow();
  expect(() => createColorifyEffect([NaN, 1, 1])).toThrow();
});
