import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  materialXAtan2,
  materialXContrast,
  materialXSafePower,
  materialXSmoothstep,
  materialXConditional,
  materialXSeparate,
} from "../src/index.js";

it("retains MaterialX numeric graph types and defaults in serialized graphs", () => {
  const b = new NodeMaterialBuilder(),
    v = b.uniform("v", "vec3"),
    x = v.swizzle("x");
  for (const scalar of [
    materialXAtan2(b),
    materialXContrast(b, v),
    materialXSafePower(b, v),
    materialXSmoothstep(b, x),
  ])
    expect(b.typeOf(scalar)).toBe("float");
  for (const [a, c] of [
    [x, v],
    [v, x],
    [v, v],
  ])
    for (const op of ["ifequal", "ifgreater", "ifgreatereq"] as const)
      expect(b.typeOf(materialXConditional(b, op, a, c, 0, v))).toBe("vec3");
  expect(b.typeOf(materialXConditional(b, "ifequal", x, 0, v, v))).toBe("vec3");
  for (const name of [undefined, null, "", "invalid", "q"])
    expect(materialXSeparate(b, v, name)).toBe(v);
  for (const output of [0, "R", "outy", "outB"])
    expect(b.typeOf(materialXSeparate(b, v, output))).toBe("float");
  expect(() => materialXSeparate(b, v, 4)).toThrow(/index/);
  b.output.color = b.vec4(materialXSmoothstep(b, v), 1);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
});
