import { expect, it } from "vitest";
import {
  SHADOW_GLSL,
  registerGlShadowAtlas,
  withShadowAtlas,
} from "../src/index.js";
import { resolveShadowAtlasGlsl } from "../src/gl-shadow-atlas-registry.js";

/**
 * #1454's receiver rule, pinned as text: r187 applies `light.shadow.bias` as a
 * raw depth addend on the receiver's reference (`ShadowNode`'s
 * `coordZ.add(bias)`, `getPointShadowDepthFn`'s `depthA`), never as a fraction
 * of the clip range, and the receiver claims `depth + bias` — a positive bias
 * darkens. The browser rows in `tests/browser/shadow-bias.spec.ts` hold the
 * arithmetic against r187 and a CPU oracle; these pins keep the shader text
 * from regressing without a browser.
 */
it("adds the bias to the single-map receiver's reference", () => {
  expect(SHADOW_GLSL).toContain("float receiver = c.z + shadowBias;");
  expect(SHADOW_GLSL).not.toContain("c.z - shadowBias");
});

it("adds the bias in the atlas cascade and extra-sun receivers", () => {
  registerGlShadowAtlas();
  const source = withShadowAtlas(SHADOW_GLSL);
  expect(source).toContain(
    "shadowTileTaps(float(cascade), c.xy, c.z + shadowBias)",
  );
  expect(source).toContain("shadowTileTaps(params.x, c.xy, c.z + params.y)");
  expect(source).not.toContain("c.z - shadowBias");
  expect(source).not.toContain("c.z - params.y");
});

it("maps the punctual receiver depth without scaling the bias", () => {
  const chunk = resolveShadowAtlasGlsl()?.chunk ?? "";
  expect(chunk).toContain(
    "return far * (z - near) / ((far - near) * z) + bias;",
  );
  expect(chunk).not.toContain("bias * (far - near)");
  expect(chunk).not.toContain("max(z - bias");
});
