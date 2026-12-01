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
