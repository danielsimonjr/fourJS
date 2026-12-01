import { createSceneLights } from "@fourjs/render";
import { expect, it } from "vitest";
import {
  SHADOW_LIGHT_UNIFORM_BYTES,
  SHADOW_PARAMS_OFFSET,
  SHADOW_PUNCTUAL_RANGE_OFFSET,
  SHADOW_FACTOR_WGSL,
  registerWebgpuVarianceShadows,
  writeShadowUniforms,
} from "../src/index.js";

it("uses raw depth and preserves atlas near/far while packing filtered moment controls", () => {
  registerWebgpuVarianceShadows();
  registerWebgpuVarianceShadows();
  expect(
    SHADOW_FACTOR_WGSL.match(/fn filteredShadowVisibility\(/g),
  ).toHaveLength(1);
  expect(SHADOW_FACTOR_WGSL).toContain("textureLoad(shadowMap");
  const lights = createSceneLights(),
    staging = new Float32Array(SHADOW_LIGHT_UNIFORM_BYTES / 4);
  lights.hasShadow = lights.shadowExtended = true;
  lights.shadowPunctualRange.set([0.1, 12, 0, 0]);
  lights.varianceShadows = Float32Array.of(3, 0.002, 0.25);
  writeShadowUniforms(staging, 0, lights);
  expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(3);
  const offset = SHADOW_PUNCTUAL_RANGE_OFFSET / 4;
  expect(staging.slice(offset, offset + 4)).toEqual(
    Float32Array.of(0.1, 12, 0.002, 0),
  );
  expect(staging[offset + 10]).toBe(0.25);
  delete lights.varianceShadows;
  writeShadowUniforms(staging, 0, lights);
  expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(0);
  expect(staging.slice(offset, offset + 4)).toEqual(
    Float32Array.of(0.1, 12, 0, 0),
  );
});
