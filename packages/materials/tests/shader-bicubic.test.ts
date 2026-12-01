import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderTextureBicubic,
  shaderTextureBicubicLevel,
} from "../src/index.js";

it("uses the default UV, one sampler and two sets of four explicit-level taps", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = shaderTextureBicubic(b, "source");
  const nodes = b.graph().nodes;
  expect(nodes).toContainEqual({ kind: "attribute", name: "uv" });
  const samples = nodes
    .filter((n) => n.kind === "texture")
    .filter((n) => n.level !== undefined);
  expect(samples).toHaveLength(8);
  expect(new Set(samples.map((n) => n.name))).toEqual(new Set(["source"]));
});
it("rejects a vector level or a non-planar UV", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() => shaderTextureBicubicLevel(b, "source", [0, 1])).toThrow(
    /scalar mip level/,
  );
  expect(() => shaderTextureBicubic(b, "source", 0.5, [1, 1, 1])).toThrow(
    /vec2 UVs/,
  );
});
