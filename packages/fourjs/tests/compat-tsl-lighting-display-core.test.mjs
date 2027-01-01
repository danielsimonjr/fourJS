import { describe, expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { threeAliases } from "../src/compat/aliases.js";
import { AmbientLight } from "../src/compat/three.js";
import { vec2, vec4 } from "../src/compat/tsl.js";
import AmbientLightDataNode from "../src/compat/addons/tsl/lighting/data/AmbientLightDataNode.js";
import { bleach } from "../src/compat/addons/tsl/display/BleachBypass.js";
import { sepia } from "../src/compat/addons/tsl/display/Sepia.js";
import { circle } from "../src/compat/addons/tsl/display/Shape.js";
import manifest from "../package.json" with { type: "json" };

function evaluateTsl(expr) {
  const builder = new NodeMaterialBuilder({ name: "compat-tsl-test" });
  const value = expr.build(builder);
  const t = builder.typeOf(value);
  if (t === "float")
    builder.output.color = builder.vec4(value, value, value, 1);
  else if (t === "vec2") builder.output.color = builder.vec4(value, 0, 1);
  else if (t === "vec3") builder.output.color = builder.vec4(value, 1);
  else builder.output.color = value;
  const mat = builder.build();
  const glsl = emitShaderGraphGlsl(mat.graph).fragment;
  const wgsl = emitShaderGraphWgsl(mat.graph).code;
  expect(glsl).toContain("void main");
  expect(wgsl).toContain("@fragment");
  const rgba = evaluateScreenGraph(mat.graph, {});
  mat.dispose();
  return rgba;
}

describe("TSL lighting and core display compatibility", () => {
  it("sums ambient RGB with intensity and clears the output when lights are removed", () => {
    const red = new AmbientLight(0xff0000, 0.75);
    const green = new AmbientLight(0x00ff00, 0.25);
    const node = new AmbientLightDataNode([red, green]);

    expect(evaluateTsl(node.setup())).toEqual([0.75, 0.25, 0, 1]);
    red.intensity = 0.5;
    node.update();
    expect(evaluateTsl(node.setup())).toEqual([0.5, 0.25, 0, 1]);
    node.setLights([]);
    expect(evaluateTsl(node.setup())).toEqual([0, 0, 0, 1]);
  });

  it("grades each RGB channel and preserves the input alpha", () => {
    const color = vec4(0.6, 0.4, 0.2, 0.75);
    expect(evaluateTsl(bleach(color, 0.5))).toEqual([
      expect.closeTo(0.558, 6),
      expect.closeTo(0.372, 6),
      expect.closeTo(0.186, 6),
      0.75,
    ]);
    expect(evaluateTsl(sepia(color))).toEqual([
      expect.closeTo(0.5812, 6),
      expect.closeTo(0.5174, 6),
      expect.closeTo(0.403, 6),
      0.75,
    ]);
  });

  it("returns a filled center, a smooth edge, and a transparent exterior", () => {
    expect(evaluateTsl(circle(vec2(0.75, 0.5), 0.4, 0.1))[0]).toBe(1);
    expect(evaluateTsl(circle(vec2(0.85, 0.5), 0.4, 0.1))[0]).toBeCloseTo(
      0.5,
      6,
    );
    expect(evaluateTsl(circle(vec2(0.95, 0.5), 0.4, 0.1))[0]).toBe(0);
  });

  it("omits each unavailable route from aliases and package exports", () => {
    const aliases = threeAliases();
    for (const route of [
      "lighting/data/DirectionalLightDataNode.js",
      "lighting/data/HemisphereLightDataNode.js",
      "lighting/data/PointLightDataNode.js",
      "lighting/data/SpotLightDataNode.js",
      "lighting/DynamicLightsNode.js",
      "lighting/ClusteredLightsNode.js",
      "lighting/LightProbeGridNode.js",
      "display/CRT.js",
      "display/boxBlur.js",
      "display/hashBlur.js",
      "display/radialBlur.js",
      "display/depthAwareBlend.js",
      "display/depthAwareBlur.js",
      "display/lensDirt.js",
      "display/MotionBlur.js",
      "display/ImportanceSampledEnvironment.js",
    ]) {
      expect(Object.hasOwn(aliases, `three/addons/tsl/${route}`)).toBe(false);
      expect(
        Object.hasOwn(manifest.exports, `./compat/addons/tsl/${route}`),
      ).toBe(false);
    }
  });
});
