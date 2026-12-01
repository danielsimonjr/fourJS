import { expect, it } from "vitest";
import {
  Node,
  NodeBuilder,
  ContextNode,
  OverrideContextNode,
} from "three/webgpu";
import { context, overrideNode, overrideNodes } from "three/tsl";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import { MAX_SHADER_GRAPH_NODES } from "../src/shader-graph.js";
import { overrideShaderInputs } from "../src/shader-input-overrides.js";

function scalar(graph, id) {
  const node = graph.nodes[id];
  if (node.kind === "constant") return node.value[0];
  if (node.kind === "binary" && node.op === "add")
    return scalar(graph, node.left) + scalar(graph, node.right);
  throw new Error("Unexpected test graph node: " + node.kind);
}

class ReferenceValue extends Node {
  constructor(read) {
    super("float");
    this.read = read;
  }
  build(builder) {
    const target = this.getShared(builder);
    return target === this ? this.read(builder) : target.generate(builder);
  }
}

it("specializes a saved flow against the single, multiple and class-form r187 overrides", () => {
  const input = new ShaderGraphBuilder(),
    out = new ShaderGraphBuilder();
  const x = input.constant(3),
    y = input.constant(5),
    sum = x.add(y);
  const twice = sum.add(sum);
  input.output.color = input.vec4(twice, 0, 0, 1);
  const source = input.graph();
  const rx = new ReferenceValue(() => 3),
    ry = new ReferenceValue(() => 5);
  const rsum = new ReferenceValue((b) => rx.build(b) + ry.build(b));
  const rtwice = new ReferenceValue((b) => rsum.build(b) + rsum.build(b));
  const four = new ReferenceValue(() => 4),
    six = new ReferenceValue(() => 6);
  const builder = new NodeBuilder(null, null, null);
  builder.shaderStage = "fragment";
  const maps = [
    new Map([[x.nodeId, out.constant(4)]]),
    new Map([
      [x.nodeId, out.constant(4)],
      [y.nodeId, out.constant(6)],
    ]),
    new Map([[sum.nodeId, out.constant(6)]]),
  ];
  const references = [
    overrideNode(rx, four, rtwice),
    overrideNodes(
      [
        [rx, four],
        [ry, () => six],
      ],
      rtwice,
      "fragment",
    ),
    new OverrideContextNode(new Map([[rsum, () => six]]), rtwice),
  ];
  const roots = maps.map((replacements) =>
    overrideShaderInputs(out, source, twice.nodeId, replacements),
  );
  out.output.color = out.vec4(...roots, 1);
  const graph = out.graph();
  const actual = roots.map((root) => scalar(graph, root.nodeId));
  expect(actual).toEqual(references.map((ref) => ref.generate(builder)));
  expect(actual).toEqual([18, 20, 12]);
  expect(scalar(source, twice.nodeId)).toBe(16);
  for (const root of roots) {
    const node = graph.nodes[root.nodeId];
    expect(node.left).toBe(node.right);
  }
});

it("uses and restores nested texture coordinates like r187 context and ContextNode", () => {
  const b = new ShaderGraphBuilder();
  const pick = () => b.sampler("map");
  const native = b.withDefaultTextureUv([0.25, 0.5], () => [
    pick(),
    b.withDefaultTextureUv([0.75, 0.5], pick),
    pick(),
  ]);
  const outside = pick();
  b.output.color = outside;
  const graph = b.graph();
  const builder = new NodeBuilder(null, null, null);
  const lookup = new ReferenceValue((frame) => frame.context.getUV());
  const inner = new ContextNode(lookup, { getUV: () => [0.75, 0.5] });
  const parent = context(
    new ReferenceValue((frame) => [
      lookup.build(frame),
      inner.generate(frame),
      lookup.build(frame),
    ]),
    { getUV: () => [0.25, 0.5] },
  );
  expect(
    native.map((s) => graph.nodes[graph.nodes[s.nodeId].uv].value),
  ).toEqual(parent.generate(builder));
  expect(builder.context.getUV).toBeUndefined();
  expect(graph.nodes[graph.nodes[outside.nodeId].uv].name).toBe("uv");
});

it("copies live dependencies once, resolves saved defines, and rejects invalid inputs before extending the destination", () => {
  const b = new ShaderGraphBuilder(),
    out = new ShaderGraphBuilder();
  const a = b.constant(2),
    dead = b.uniform("dead", "float");
  const chosen = b.define("active").select("active", a, dead);
  b.output.color = b.vec4(chosen, chosen, chosen, 1);
  const graph = b.graph(),
    leaf = out.constant(7);
  const dest = overrideShaderInputs(out, graph, chosen.nodeId, new Map());
  expect(dest.nodeId).toBe(1);
  expect(
    overrideShaderInputs(
      out,
      graph,
      chosen.nodeId,
      new Map([[chosen.nodeId, leaf]]),
    ),
  ).toBe(leaf);
  const originalCount = out.nodeCount;
  expect(() => overrideShaderInputs(out, graph, -1, new Map())).toThrow();
  expect(() =>
    overrideShaderInputs(out, graph, a.nodeId, new Map([[0.5, leaf]])),
  ).toThrow();
  expect(() =>
    overrideShaderInputs(out, graph, a.nodeId, new Map([[a.nodeId, a]])),
  ).toThrow();
  expect(() =>
    overrideShaderInputs(
      new ShaderGraphBuilder("screen"),
      graph,
      a.nodeId,
      new Map(),
    ),
  ).toThrow();
  expect(out.nodeCount).toBe(originalCount);
  const wrong = out.constant([1, 2]);
  expect(() =>
    overrideShaderInputs(out, graph, a.nodeId, new Map([[a.nodeId, wrong]])),
  ).toThrow();
  out.output.color = out.vec4(dest, dest, dest, 1);
  expect(out.graph().nodes[dest.nodeId].value).toEqual([2]);
  while (out.nodeCount < MAX_SHADER_GRAPH_NODES) out.constant(0);
  expect(() =>
    overrideShaderInputs(out, graph, chosen.nodeId, new Map()),
  ).toThrow();
  expect(out.nodeCount).toBe(MAX_SHADER_GRAPH_NODES);
});
