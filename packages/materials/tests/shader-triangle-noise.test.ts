import { expect, it } from "vitest";
import { ShaderGraphBuilder, shaderTriangleNoise3d } from "../src/index.js";

it("serializes triangle noise with dynamic speed and time inputs", () => {
  const b = new ShaderGraphBuilder("screen");
  const value = shaderTriangleNoise3d(
    b,
    b.uniform("point", "vec3"),
    b.uniform("speed", "float"),
    b.uniform("elapsed", "float"),
  );
  expect(b.typeOf(value)).toBe("float");
  b.output.color = b.vec4(value, value, value, 1);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
});

it("rejects mismatched coordinate, speed and time dimensions", () => {
  const b = new ShaderGraphBuilder("screen"),
    point = b.uniform("p", "vec3");
  expect(() => shaderTriangleNoise3d(b, b.vec2(1, 2), 1, 1)).toThrow(/vec3/);
  expect(() => shaderTriangleNoise3d(b, point, point, 0)).toThrow(/scalar/);
  expect(() => shaderTriangleNoise3d(b, point, 0, point)).toThrow(/scalar/);
});
