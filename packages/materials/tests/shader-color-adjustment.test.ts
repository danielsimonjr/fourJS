import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderCdl,
  shaderHue,
  shaderHsvToRgb,
  shaderRgbToHsv,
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

it("retains composable three-channel HSV graph inputs and rejects invalid ranks", () => {
  const b = new ShaderGraphBuilder("surface"),
    v = b.uniform("rgb", "vec3");
  b.output.color = b.vec4(shaderHsvToRgb(b, shaderRgbToHsv(b, v)), 1);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  for (const convert of [shaderHsvToRgb, shaderRgbToHsv])
    expect(() => convert(b, b.constant(1))).toThrow(/vec3/);
});

it("broadcasts MaterialX arithmetic identity operands across a live RGB value", () => {
  const b = new ShaderGraphBuilder("surface");
  const input = b.uniform("rgb", "vec3");
  b.output.color = b.vec4(input.add().multiply().divide(), 1);
  const graph = b.graph();
  expect(
    graph.nodes.filter((node) => node.kind === "binary").map((node) => node.op),
  ).toEqual(["add", "multiply", "divide"]);
});
