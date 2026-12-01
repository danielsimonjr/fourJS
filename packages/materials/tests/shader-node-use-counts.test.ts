import { expect, it } from "vitest";
import { NodeMaterialBuilder, shaderNodeUseCounts } from "../src/index.js";

it("counts references from live operands, roots, and each specialized branch", () => {
  const b = new NodeMaterialBuilder();
  const condition = b.uniform("enabled", "float");
  const left = b.constant(1);
  const right = b.constant(2);
  const unused = b.constant(3);
  const variant = b.select("right", right, left);
  const value = condition.choose(variant, left);
  const color = b.vec4(value, value, 0, 1);
  b.output.color = color;
  b.output.coverage = value;
  for (const enabled of [false, true]) {
    b.define("right", enabled);
    const graph = b.graph();
    const { vertex, fragment } = shaderNodeUseCounts(graph);
    expect(vertex).toEqual(graph.nodes.map(() => 0));
    expect(
      [condition, left, right, unused, variant, value, color].map(
        (n) => fragment[n.nodeId],
      ),
    ).toEqual([1, enabled ? 1 : 2, enabled ? 1 : 0, 0, 1, 3, 1]);
  }
});

it("shares a vertex varying between fragment uses and counts extra vertex roots", () => {
  const b = new NodeMaterialBuilder();
  const x = b.uv().swizzle("x");
  const a = b.interpolate(x);
  const c = b.interpolate(x);
  b.output.color = b.vec4(a, c, x, 1);
  b.output.clipDistances = [x, x];
  const { vertex, fragment } = shaderNodeUseCounts(b.graph());
  expect([vertex[x.nodeId], fragment[x.nodeId]]).toEqual([3, 1]);
  expect([a, c].map((n) => vertex[n.nodeId])).toEqual([0, 0]);
  expect([a, c].map((n) => fragment[n.nodeId])).toEqual([1, 1]);
});

it("rejects an invalid graph through the same validation as compilation", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(1, 0, 0, 1);
  expect(() => shaderNodeUseCounts({ ...b.graph(), color: 999 })).toThrow(
    RangeError,
  );
});
