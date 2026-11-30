import { createSceneLights } from "@fourjs/render";
import { expect, it, vi } from "vitest";
import {
  registerGlVarianceShadows,
  registerGlShadowAtlas,
  withShadowAtlas,
  SHADOW_GLSL,
} from "../src/index.js";
import { varianceReceiver } from "../src/gl-variance-registry.js";

it("extends the registered shadow atlas and uploads or clears the per-view filter", () => {
  registerGlShadowAtlas();
  registerGlVarianceShadows();
  const source = varianceReceiver!.shader(withShadowAtlas(SHADOW_GLSL));
  expect(source).toContain(
    "filteredShadowVisibility(base, texel, lo, hi, receiver)",
  );
  expect(source).toContain("filteredShadowVisibility(c.xy");
  const location = {},
    gl = { getUniformLocation: () => location, uniform3fv: vi.fn() };
  const atlas = vi.fn();
  const upload = varianceReceiver!.bind(gl, {}, atlas);
  const lights = createSceneLights();
  const active = Float32Array.of(3, 0.001, 0.2);
  lights.varianceShadows = active;
  upload(lights);
  delete lights.varianceShadows;
  upload(lights);
  expect(atlas).toHaveBeenCalledTimes(2);
  expect(gl.uniform3fv.mock.calls).toEqual([
    [location, active],
    [location, new Float32Array(3)],
  ]);
  varianceReceiver!.bind({ ...gl, getUniformLocation: () => null }, {})(lights);
  expect(gl.uniform3fv).toHaveBeenCalledTimes(2);
});
