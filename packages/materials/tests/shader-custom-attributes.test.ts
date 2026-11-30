import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  analyzeShaderGraph,
  type ShaderGraph,
} from "../src/index.js";

describe("custom attribute reflection", () => {
  it("reflects each reachable name once and ignores unused streams", () => {
    const b = new NodeMaterialBuilder();
    b.customAttribute("unused", "vec2", "instance");
    const red = b.customAttribute("red", "float");
    const repeat = b.customAttribute("red", "float");
    b.output.color = b.vec4(red, repeat, 0, 1);
    b.output.positionOffset = b.customAttribute("shift", "vec3", "instance");
    expect(analyzeShaderGraph(b.graph()).reflection.customAttributes).toEqual([
      { name: "red", type: "float", rate: "vertex" },
      { name: "shift", type: "vec3", rate: "instance" },
    ]);
  });
  it("rejects incompatible declarations and invalid names or rates", () => {
    const b = new NodeMaterialBuilder();
    const f = b.customAttribute("v", "float");
    const i = b.customAttribute("v", "float", "instance");
    b.output.color = b.vec4(f, i, 0, 1);
    expect(() => b.graph()).toThrow();
    const attr = {
      kind: "customAttribute",
      name: "tint",
      type: "vec4",
      rate: "vertex",
    };
    for (const fields of [
      { name: "uv" },
      { name: "bad-input" },
      { name: "a__b" },
      { name: "x".repeat(65) },
      { type: "mat3" },
      { rate: "face" },
    ]) {
      const graph = {
        domain: "surface",
        nodes: [{ ...attr, ...fields }],
        color: 0,
      } as unknown as ShaderGraph;
      expect(() => analyzeShaderGraph(graph)).toThrow();
    }
    expect(() =>
      analyzeShaderGraph({
        domain: "screen",
        nodes: [attr],
        color: 0,
      } as unknown as ShaderGraph),
    ).toThrow();
  });
});
