import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";

it("transforms directions with three- and four-dimensional matrices", () => {
  const b = new ShaderGraphBuilder("screen");
  const normal = b.uniform("normal", "vec3");
  for (const dimension of ["mat3", "mat4"] as const) {
    const matrix = b.uniform(dimension + "Value", dimension);
    expect(b.typeOf(normal.transformDirection(matrix))).toBe("vec3");
    expect(b.typeOf(normal.transformNormalByInverseViewMatrix(matrix))).toBe(
      "vec3",
    );
  }
  expect(() => normal.transformDirection(1)).toThrow(/mat3 or mat4/);
  expect(() => b.vec2(1, 0).transformDirection(1)).toThrow(/vec3/);
});
