import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderFunction,
  analyzeShaderGraph,
} from "../src/index.js";
it("preserves indexed color defaults in reflected graphs and reusable functions", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vertexColor(2);
  const graph = b.graph();
  const fn = new ShaderFunction({ name: "readTint", graph, parameters: [] });
  const caller = new NodeMaterialBuilder();
  caller.output.color = fn.call(caller);
  expect(caller.graph().nodes).toContainEqual({
    kind: "customAttribute",
    name: "color2",
    rate: "vertex",
    type: "vec4",
    vertexColor: true,
  });
  expect(analyzeShaderGraph(graph).reflection.customAttributes).toEqual([
    { name: "color2", rate: "vertex", type: "vec4", vertexColor: true },
  ]);
  expect(() => b.vertexColor(-1)).toThrow(RangeError);
  for (const patch of [
    { rate: "instance" },
    { type: "vec2" },
    { name: "other" },
    { vertexColor: false },
  ]) {
    const invalid = structuredClone(graph);
    Object.assign(invalid.nodes[graph.color], patch);
    expect(() => analyzeShaderGraph(invalid)).toThrow(/Invalid vertex color/);
  }
  const mixed = new NodeMaterialBuilder();
  mixed.output.color = mixed
    .vertexColor(2)
    .add(mixed.customAttribute("color2", "vec4"));
  expect(() => mixed.graph()).toThrow(/Conflicting/);
});
