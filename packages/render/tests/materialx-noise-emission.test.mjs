import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  analyzeShaderGraph,
  materialXCell,
  materialXFractal,
  materialXPerlin,
  materialXWorley,
} from "@fourjs/materials";
import { materialXNoiseCall, materialXNoiseSource } from "../src/index.js";

it.each([false, true])(
  "emits MaterialX kernels only for the required shader stages (WGSL %s)",
  (gpu) => {
    const b = new NodeMaterialBuilder();
    const point = b.attribute("position");
    b.output.positionOffset = materialXPerlin(b, point, { channels: 3 });
    const cells = materialXCell(b, b.uv());
    const rgb = materialXCell(b, point, 3);
    const distances = materialXWorley(b, b.uv(), { channels: 2 });
    const id = materialXWorley(b, point, { channels: 3, style: 1 });
    const fractal = materialXFractal(b, point, { channels: 4 });
    b.output.color = b
      .vec4(rgb.add(id).add(b.vec3(distances, cells)), 1)
      .add(fractal);
    const graph = b.build().graph;
    const analysis = analyzeShaderGraph(graph);
    const fragment = materialXNoiseSource(graph, gpu, analysis.colorReachable);
    const vertex = materialXNoiseSource(graph, gpu, analysis.offsetReachable);
    expect(vertex).toContain("mxPerlin(");
    expect(vertex).not.toContain("mxCell3(");
    expect(fragment).toContain("mxFractal(");
    expect(fragment).toContain("mxWorley(");
    expect(fragment).not.toContain("mxPerlin(");
    expect(materialXNoiseSource(graph, gpu)).toContain("mxPerlin(");
    expect(materialXNoiseSource(graph, gpu, [])).toBe("");
    expect(
      materialXNoiseSource(
        graph,
        gpu,
        analysis.colorReachable,
        analysis.offsetReachable,
      ),
    ).toBe(materialXNoiseSource(graph, gpu));
    const calls = graph.nodes
      .filter((n) => n.kind === "materialXNoise")
      .map((n) => materialXNoiseCall(n, analysis.nodeTypes, gpu));
    expect(calls).toEqual([
      expect.stringMatching(/^mxPerlin\(n\d+, false, 3\)\.xyz$/),
      expect.stringMatching(/^mxCell1\(vec3f?\(n\d+,0.0\), true\)$/),
      expect.stringMatching(/^mxCell3\(n\d+, false\)$/),
      expect.stringMatching(/^mxWorley\(vec3f?\(.* true, .* 2\)\.xy$/),
      expect.stringMatching(/^mxWorley\(n\d+, false, .* 3\)$/),
      expect.stringMatching(/^mxFractal\(n\d+, false, .* 4\)$/),
    ]);
  },
);
