import { expect, it } from "vitest";
import { ShaderGraphBuilder, analyzeShaderGraph } from "@fourjs/materials";
import { sampleDepthCompare } from "../src/sample-depth-compare.js";

it("compares a reference against raw depth and interpolates each sample's result for linear filtering", () => {
  for (const filter of ["nearest", "linear"] as const) {
    const b = new ShaderGraphBuilder("screen");
    const visibility = sampleDepthCompare(
      b,
      0.375,
      filter === "nearest" ? {} : { uv: [0.4, 0.6], filter, comparison: ">=" },
    );
    b.output.color = b.vec4(visibility, visibility, visibility, 1);
    const graph = b.graph();
    expect(analyzeShaderGraph(graph).reflection.textures).toEqual([
      { name: "sourceDepth" },
    ]);
    expect(graph.nodes.filter((n) => n.kind === "texture")).toHaveLength(
      filter === "nearest" ? 1 : 4,
    );
    expect(
      graph.nodes.filter(
        (n) =>
          n.kind === "binary" && n.op === (filter === "nearest" ? "<=" : ">="),
      ),
    ).toHaveLength(filter === "nearest" ? 1 : 4);
    expect(graph.nodes.filter((n) => n.kind === "mix")).toHaveLength(
      filter === "nearest" ? 0 : 3,
    );
  }
  expect(() =>
    sampleDepthCompare(new ShaderGraphBuilder("surface"), 1),
  ).toThrow(/screen graph/);
});
