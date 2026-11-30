import { Scene } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  collectSceneLights,
  createSceneLights,
  setVarianceShadows,
} from "../src/index.js";

it("keeps variance settings local to each root and clears reused light collection state", () => {
  const scene = new Scene(),
    other = new Scene(),
    lights = createSceneLights();
  setVarianceShadows(scene, {});
  collectSceneLights(scene, lights);
  expect(lights.varianceShadows).toEqual(Float32Array.of(2, 0.00002, 0.2));
  setVarianceShadows(scene, {
    radius: 8,
    minimumVariance: 0,
    lightBleedReduction: 0,
  });
  for (const invalid of [
    { radius: 0 },
    { radius: 9 },
    { radius: 1.5 },
    { minimumVariance: NaN },
    { minimumVariance: -1 },
    { minimumVariance: 2 },
    { lightBleedReduction: Infinity },
    { lightBleedReduction: -1 },
    { lightBleedReduction: 1 },
  ]) {
    expect(() => setVarianceShadows(scene, invalid)).toThrow(RangeError);
  }
  collectSceneLights(scene, lights);
  expect(lights.varianceShadows).toEqual(Float32Array.of(8, 0, 0));
  collectSceneLights(other, lights);
  expect(lights.varianceShadows).toBeUndefined();
  setVarianceShadows(scene, null);
  collectSceneLights(scene, lights);
  expect(lights.varianceShadows).toBeUndefined();
});
