import { expect, it } from "vitest";
import { defined as referenceDefined, float } from "three/tsl";
import {
  ShaderGraphBuilder,
  shaderDefined,
  shaderConvert,
  shaderFloat,
  shaderInt,
  shaderMat2,
  shaderSplit,
  shaderVec3,
} from "../src/index.js";

it("matches r187 defined() on host values and embedded constant nodes", () => {
  for (const value of [0, 0.25, false, true, ""]) {
    expect(shaderDefined(value)).toBe(referenceDefined(value));
  }
  const builder = new ShaderGraphBuilder("screen");
  const live = shaderFloat(builder, 0);
  expect(shaderDefined(live, builder)).toBe(referenceDefined(float(0)));
  const nonzero = shaderFloat(builder, 0.125);
  expect(shaderDefined(nonzero, builder)).toBe(referenceDefined(float(0.125)));
});

it("constructs shader matrices and conversions with stable types", () => {
  const b = new ShaderGraphBuilder("screen");
  const matrix = shaderMat2(b, [0.5, 0], [0, 1.25]);
  const vector = shaderVec3(b, 0.2, 0.3, 0.4);
  const converted = shaderConvert(b, shaderInt(b, -2), "float");
  const split = shaderSplit(b, vector, "zx");
  expect(b.typeOf(matrix)).toBe("mat2");
  expect(b.typeOf(converted)).toBe("float");
  expect(b.typeOf(split)).toBe("vec2");
  b.output.color = b.vec4(
    split.swizzle("x"),
    split.swizzle("y"),
    converted,
    matrix.determinant(),
  );
  expect(() => b.graph()).not.toThrow();
});
