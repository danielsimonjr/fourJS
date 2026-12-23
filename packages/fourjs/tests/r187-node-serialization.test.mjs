import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  parseThreeShaderNode,
  parseThreeTextureResources,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function evaluate(document, uv = [0, 0]) {
  const graph = new ShaderGraphBuilder("screen");
  const { expression } = parseThreeShaderNode(document, graph);
  const width = graph.typeOf(expression);
  graph.output.color =
    width === "vec2"
      ? graph.vec4(expression, 0, 1)
      : width === "vec3"
        ? graph.vec4(expression, 1)
        : expression;
  return evaluateScreenGraph(graph.graph(), { uv });
}

it("restores r187 attribute conversions, swizzles and Euler order from nested node records", () => {
  // Node documents written by r187 Node.toJSON.
  const { data, swizzle } = reference("attribute nodes");
  expect(evaluate(data, [-0.25, 0.5])).toEqual([0.625, 0.375, 0, 1]);
  expect(evaluate(swizzle, [0.25, 0.5])).toEqual([0, 1, 0, 1]);
  expect(() => evaluate({ ...data, convertTo: "vec3|constructor" })).toThrow(
    /conversion/,
  );
  expect(() => evaluate({ ...swizzle, components: "xx;" })).toThrow(
    /components/,
  );

  for (const order of ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"]) {
    // A RotateNode document and its point rotated by Vector3.applyEuler.
    const { json, expected } = reference(`rotate ${order}`);
    const actual = evaluate(json);
    expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 6));
  }
  const { flat, xy } = reference("rotate 2D");
  evaluate(flat)
    .slice(0, 2)
    .forEach((value, i) => expect(value).toBeCloseTo(xy[i], 6));
  expect(() => evaluate({ ...flat, order: "xxx" })).toThrow(/rotation order/);
});

it("imports indexed r187 color attributes with opaque white fallback", () => {
  for (const index of [0, 1, 2]) {
    const document = reference(`vertexColor(${index})`);
    const graph = new ShaderGraphBuilder();
    graph.output.color = parseThreeShaderNode(document, graph).expression;
    expect(graph.graph().nodes[0]).toMatchObject({
      type: "vec4",
      name: "color" + index,
      vertexColor: true,
    });
    expect(() =>
      parseThreeShaderNode({ ...document, index: "2" }, graph),
    ).toThrow(/index/);
  }
});

it("preserves 2D gather channels and derivatives, rejecting unrepresentable r187 texture selectors", () => {
  // Documents of r187 TextureNode variants, with the operands of each. The
  // rejected ones use valid r187 nodes that fourJS cannot represent.
  const { sample: base, accepted, rejected } = reference("texture nodes");
  const resources = parseThreeTextureResources(base);
  function imported(document) {
    const graph = new ShaderGraphBuilder();
    graph.output.color = parseThreeShaderNode(
      document,
      graph,
      resources,
    ).expression;
    return graph.graph().nodes;
  }
  try {
    for (const { document, offset, gather, grad, bias } of accepted) {
      const nodes = imported(document);
      const tex = nodes.at(-1);
      expect(tex.kind).toBe("texture");
      if (offset) expect(tex.offset).toEqual(offset);
      if (gather !== undefined) expect(tex.gather).toBe(gather);
      else if (grad)
        expect(tex.grad.map((id) => nodes[id].value)).toEqual(grad);
      else expect(nodes[tex.bias].value).toEqual([bias]);
    }
    for (const doc of rejected)
      expect(() => imported(doc)).toThrow(/invalid Three shader node/);
  } finally {
    resources.dispose();
  }
});
