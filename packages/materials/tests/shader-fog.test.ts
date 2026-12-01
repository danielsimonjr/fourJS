import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderRangeFogFactor,
  shaderDensityFogFactor,
  shaderExponentialHeightFogFactor,
  shaderFog,
} from "../src/index.js";

it("preserves user-authored fog uniforms and the source alpha through graph serialization", () => {
  const b = new ShaderGraphBuilder("screen");
  const depth = b.uniform("cameraDepth", "float");
  const density = b.uniform("density", "float");
  const range = shaderRangeFogFactor(b, 1, 10, depth);
  const exponential = shaderDensityFogFactor(b, density, depth);
  const height = shaderExponentialHeightFogFactor(
    b,
    density,
    b.uniform("threshold", "float"),
    b.uniform("worldY", "float"),
    depth,
  );
  for (const factor of [range, exponential, height])
    expect(b.typeOf(factor)).toBe("float");
  b.output.color = shaderFog(
    b,
    b.uniform("rgba", "vec4"),
    b.uniform("fogColor", "vec3"),
    height,
  );
  expect(b.typeOf(b.output.color)).toBe("vec4");
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
});
