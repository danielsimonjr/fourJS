import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  materialXDirectionalRamp,
  materialXFourCornerRamp,
  materialXPlace2d,
  materialXAntialiasedStep,
} from "../src/index.js";
it("serializes primary UV ramps, scalar edge widths and dynamic placement order", () => {
  const b = new ShaderGraphBuilder("surface");
  const placed = materialXPlace2d(b, b.uv(), {
    operationOrder: b.uniform("order", "float"),
  });
  const corners = materialXFourCornerRamp(
    b,
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
    [1, 1, 1],
    placed,
  );
  b.output.color = b.vec4(
    corners,
    materialXDirectionalRamp(b, "y", 0, 1, undefined, 0.5),
  );
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(b.typeOf(materialXPlace2d(b, b.uv(), { operationOrder: 1 }))).toBe(
    "vec2",
  );
  expect(b.typeOf(materialXPlace2d(b, b.uv()))).toBe("vec2");
  expect(b.typeOf(materialXFourCornerRamp(b, 0, 0.25, 0.5, 1))).toBe("float");
  expect(() => materialXDirectionalRamp(b, "x", 0, 1, b.constant(0))).toThrow(
    /vec2/,
  );
  expect(() => materialXAntialiasedStep(b, b.uv(), b.constant(0))).toThrow(
    /scalar/,
  );
  expect(() => materialXAntialiasedStep(b, 0, b.uv())).toThrow(/scalar/);
  expect(() => materialXPlace2d(b, b.uv(), { scale: 3 })).toThrow(/vec2/);
  expect(() => materialXPlace2d(b, b.constant(1))).toThrow(/vec2/);
});
