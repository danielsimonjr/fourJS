import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  analyzeShaderGraph,
  materialXCell,
  materialXFractal,
  materialXPerlin,
  materialXUnifiedNoise,
  materialXWorley,
  ShaderFunction,
} from "../src/index.js";

it("preserves lattice dimensions, result widths and references when saving a noise graph", () => {
  const b = new NodeMaterialBuilder();
  const p = b.uniform("coordinates", "vec2");
  const cells = materialXCell(b, p, 3);
  const octave = b.uniform("octaves", "float");
  const fractal = materialXFractal(b, p, { channels: 2, octaves: octave });
  const field = materialXWorley(b, p, { channels: 3, jitter: octave });
  b.output.color = b.vec4(cells.add(field).add(b.vec3(fractal, 0)), 1);
  const graph = JSON.parse(JSON.stringify(b.build().graph));
  const ref = analyzeShaderGraph(graph);
  expect(
    graph.nodes.flatMap((node, i) =>
      node.kind === "materialXNoise"
        ? [[node.field, ref.nodeTypes[node.position], ref.nodeTypes[i]]]
        : [],
    ),
  ).toEqual([
    ["cell", "vec2", "vec3"],
    ["fractal", "vec3", "vec2"],
    ["worley", "vec2", "vec3"],
  ]);
  const f = new ShaderFunction({
    name: "noise",
    graph,
    parameters: ["coordinates", "octaves"],
  });
  const other = new NodeMaterialBuilder();
  other.output.color = f.call(other, other.uv(), other.constant(3));
  expect(analyzeShaderGraph(other.build().graph).nodeTypes.at(-1)).toBe("vec4");
});

it("rejects invalid dimensions, result sizes and malformed serialized noise fields", () => {
  const b = new NodeMaterialBuilder();
  const original = materialXCell(b, b.uv());
  b.output.color = b.vec4(original, original, original, 1);
  const graph = b.build().graph,
    index = graph.nodes.findIndex((n) => n.kind === "materialXNoise"),
    base = graph.nodes[index];
  for (const update of [
    { field: "absent" },
    { channels: 0 },
    { channels: 4 },
    { field: "perlin", channels: 2 },
    { field: "worley", channels: 4 },
    { parameters: [0] },
    { field: "fractal", channels: 3, parameters: [0, 0, 0] },
    { field: "fractal", parameters: [0, 0, 0] },
    { parameters: null },
    { position: -1 },
  ]) {
    const copy = structuredClone(graph);
    copy.nodes[index] = { ...base, ...update };
    expect(() => analyzeShaderGraph(copy)).toThrow();
  }
  const bad = new NodeMaterialBuilder();
  const value = materialXPerlin(bad, bad.constant(1));
  bad.output.color = bad.vec4(value, value, value, 1);
  expect(() => bad.build()).toThrow(/coordinates/);
});

it("supports shared procedural noise in vertex offsets and scalar fragment outputs", () => {
  const b = new NodeMaterialBuilder();
  const p = b.attribute("position");
  const offset = materialXPerlin(b, p, { channels: 3 });
  const f = materialXUnifiedNoise(b, 3, p, { clampOutput: true, octaves: 0 });
  b.output.positionOffset = offset;
  b.output.color = b.vec4(f, f, f, 1);
  const graph = b.build().graph,
    analysis = analyzeShaderGraph(graph);
  expect(
    graph.nodes.flatMap((node, i) =>
      node.kind === "materialXNoise"
        ? [
            [
              node.field,
              analysis.offsetReachable[i],
              analysis.colorReachable[i],
            ],
          ]
        : [],
    ),
  ).toEqual([
    ["perlin", true, false],
    ["fractal", false, true],
  ]);
});
