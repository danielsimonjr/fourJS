import { expect, it } from "vitest";
import {
  createBrightnessContrastEffect,
  createExposureEffect,
  createHueSaturationEffect,
  createColorCorrectionEffect,
} from "../src/index.js";
it("keeps each adjustment's uniforms independent while sharing compiled graphs", () => {
  const exposure = createExposureEffect(),
    bright = createBrightnessContrastEffect(0.2, 0.5),
    muted = createBrightnessContrastEffect();
  expect(bright.graph).toBe(exposure.graph);
  expect(bright.uniforms).toMatchObject({
    brightness: 0.2,
    numerator: 1,
    denominator: 0.5,
  });
  expect(muted.uniforms).toMatchObject({
    brightness: 0,
    numerator: 1,
    denominator: 1,
  });
  expect(createHueSaturationEffect().uniforms).toMatchObject({
    weights: [1, 0, 0],
  });
  expect(createHueSaturationEffect(1, 1).graph).toBe(
    createHueSaturationEffect(-1, -1).graph,
  );
  const gain: [number, number, number] = [0.4, 0.5, 0.6];
  const correction = createColorCorrectionEffect(undefined, gain);
  gain[0] = 0;
  expect(correction.uniforms?.gain).toEqual([0.4, 0.5, 0.6]);
  expect(correction.graph).toBe(createColorCorrectionEffect().graph);
  expect(() => createHueSaturationEffect(0, 1.001)).toThrow();
  expect(() => createExposureEffect(NaN)).toThrow();
});
