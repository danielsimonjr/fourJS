import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderCdl,
  shaderHue,
  shaderLuminance,
  shaderPosterize,
  shaderSaturation,
  shaderVibrance,
} from "../src/index.js";

it("supports default grading parameters in serializable screen graphs", () => {
  const b = new ShaderGraphBuilder("screen");
  const rgba = b.uniform("pixel", "vec4"),
    rgb = rgba.swizzle("xyz");
  expect(b.typeOf(shaderLuminance(rgb))).toBe("float");
  for (const result of [
    shaderHue(b, rgb),
    shaderSaturation(rgb),
    shaderVibrance(rgb),
    shaderPosterize(rgb, 6),
  ])
    expect(b.typeOf(result)).toBe("vec3");
  b.output.color = shaderCdl(b, rgba);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(() => b.typeOf(shaderCdl(b, rgb))).toThrow();
});

it("accepts shader-valued CDL and luminance parameters", () => {
  const b = new ShaderGraphBuilder("screen"),
    p = b.uniform("grade", "vec3");
  const color = shaderCdl(b, b.vec4(p, 1), {
    slope: p,
    offset: p,
    power: p,
    saturation: p.swizzle("x"),
    coefficients: p,
  });
  expect(b.typeOf(color)).toBe("vec4");
});
