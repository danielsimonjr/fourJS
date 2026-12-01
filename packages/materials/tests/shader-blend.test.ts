import { expect, it } from "vitest";
import { blendShaderColors, ShaderGraphBuilder } from "../src/index.js";

it("builds serializable RGB blends and rejects colors of the wrong width", () => {
  for (const mode of ["burn", "dodge", "screen", "overlay"] as const) {
    const b = new ShaderGraphBuilder("screen");
    const result = blendShaderColors(
      b,
      mode,
      [0, 0.5, 1],
      b.uniform("top", "vec3"),
    );
    b.output.color = b.vec4(result, 1);
    expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
    expect(() => blendShaderColors(b, mode, 0, [0, 0, 0])).toThrow(/vec3/);
  }
});

it("composes RGBA source-over only with alpha on both inputs", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = blendShaderColors(
    b,
    "source-over",
    [1, 0, 0, 0.5],
    [0, 0, 1, 0.25],
  );
  expect(b.typeOf(b.output.color)).toBe("vec4");
  expect(() =>
    blendShaderColors(b, "source-over", [1, 0, 0, 1], [0, 0, 1]),
  ).toThrow(/vec4/);
});
