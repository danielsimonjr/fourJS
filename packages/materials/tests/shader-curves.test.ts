import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderGain,
  shaderParabola,
  shaderPowerCurve,
  shaderSinc,
} from "../src/index.js";

it("serializes four scalar shaping functions using shader-valued powers", () => {
  const b = new ShaderGraphBuilder("screen");
  const x = b.uniform("x", "float"),
    p = b.uniform("p", "float");
  b.output.color = b.vec4(
    shaderParabola(x, p),
    shaderGain(x, p),
    shaderPowerCurve(x, p, 2),
    shaderSinc(x, p),
  );
  expect(b.typeOf(shaderPowerCurve(x, 2, 3))).toBe("float");
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
});

it("preserves scalar and vector widths in power and reciprocal expressions", () => {
  const b = new ShaderGraphBuilder("screen");
  const x = b.uniform("value", "float"),
    v = b.vec2(x, x);
  for (const input of [x, v]) {
    const width = b.typeOf(input);
    for (const e of [
      input.square(),
      input.cube(),
      input.fourthPower(),
      input.cbrt(),
      input.reciprocal(),
      input.inverseSqrt(),
      input.oneMinus(),
      input.difference(0.25),
    ])
      expect(b.typeOf(e)).toBe(width);
    expect(b.typeOf(input.lengthSq())).toBe("float");
  }
});
