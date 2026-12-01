import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";

it("samples one shared binding in all three projections by default", () => {
  const builder = new ShaderGraphBuilder("surface");
  builder.output.color = builder.triplanarTexture("albedo");
  expect(
    builder
      .graph()
      .nodes.filter((node) => node.kind === "texture")
      .map((node) => node.name),
  ).toEqual(["albedo", "albedo", "albedo"]);
});

it("requires a vec3 position and normal and a scalar scale", () => {
  for (const options of [
    { position: 1 },
    { normal: 1 },
    { scale: [1, 1] as const },
  ]) {
    const builder = new ShaderGraphBuilder("surface");
    expect(() => builder.triplanarTexture("map", options)).toThrow(/vec3/);
  }
});
