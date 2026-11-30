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
  const upload = varianceReceiver!.bind(gl, {});
  const active = Float32Array.of(3, 0.001, 0.2);
  upload(active);
  upload();
  expect(gl.uniform3fv.mock.calls).toEqual([
    [location, active],
    [location, new Float32Array(3)],
  ]);
  varianceReceiver!.bind({ ...gl, getUniformLocation: () => null }, {})();
  expect(gl.uniform3fv).toHaveBeenCalledTimes(2);
});
