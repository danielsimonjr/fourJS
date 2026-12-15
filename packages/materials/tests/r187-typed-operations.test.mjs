import { expect, it } from "vitest";
import { NodeBuilder, WebGLCoordinateSystem } from "three/webgpu";
import { property } from "three/tsl";
import {
  ShaderGraphBuilder,
  shaderBitcountNode,
  shaderConvertNode,
  shaderSplitNode,
  shaderMathNode,
  shaderPackFloatNode,
  shaderUnpackFloatNode,
  shaderPacked4x8IntegerNode,
  shaderOperatorNode,
  shaderFn,
  shaderGetCurrentStack,
  shaderIf,
} from "../src/index.js";

it("uses r187's leading columns when narrowing matrices, and zero and one when extending vectors", () => {
  const b = new ShaderGraphBuilder("screen");
  const matrix = b.uniform("m", "mat4");
  const small = shaderConvertNode(b, matrix, "mat3");
  const smaller = shaderConvertNode(b, small, "mat2");
  expect(shaderConvertNode(b, matrix, "mat4")).toBe(matrix);
  expect(b.typeOf(shaderConvertNode(b, 2, "mat2"))).toBe("mat2");
  expect(b.typeOf(shaderConvertNode(b, [1, 2, 3], "mat2"))).toBe("mat2");
  expect(b.typeOf(shaderConvertNode(b, [1, 2, 3], "ivec3|uvec3"))).toBe(
    "uvec3",
  );
  expect(() => shaderConvertNode(b, matrix, "vec2")).toThrow(/cannot map/);
  expect(() => shaderConvertNode(b, matrix, "constructor")).toThrow(
    /conversion/,
  );
  const xy = b.constant([0.25, 0.75]);
  const extended = shaderSplitNode(b, xy, "wzyx");
  b.output.color = extended;
  const nodes = b.graph().nodes;
  expect(
    nodes[nodes[extended.nodeId].source].parts.map((id) => nodes[id].value),
  ).toEqual([[0.25, 0.75], [0], [1]]);
  for (const [width, expr] of [
    [2, smaller],
    [3, small],
  ]) {
    const reference = new NodeBuilder(
      null,
      { debug: { diagnostics: {} }, coordinateSystem: WebGLCoordinateSystem },
      null,
    );
    reference.setShaderStage("fragment");
    const ref = property("mat" + (width + 1), "m").convert("mat" + width);
    const columns = reference.flowStagesNode(ref).result.replace(/\s+/g, "");
    const actual = nodes[expr.nodeId].parts.map((id) => {
      const swizzle = nodes[id],
        product = nodes[swizzle.source],
        basis = nodes[product.right].value;
      expect(product.op).toBe("multiply");
      expect(basis.filter((x) => x === 1)).toHaveLength(1);
      return "m[" + basis.indexOf(1) + "]." + swizzle.pattern;
    });
    expect("mat" + width + "(" + actual.join(",") + ")").toBe(columns);
  }
});

it("retains typed math and packed result widths and refuses invalid layouts", () => {
  const b = new ShaderGraphBuilder("screen");
  const a = b.constant([0.25, 0.5, 0.75]),
    c = b.constant([1, 0, 0]);
  for (const method of [
    "cross",
    "distance",
    "pow",
    "min",
    "max",
    "reflect",
    "mod",
  ])
    expect(b.typeOf(shaderMathNode(b, method, a, c))).toBe(
      method === "distance" ? "float" : "vec3",
    );
  for (const method of [
    "countOneBits",
    "countLeadingZeros",
    "countTrailingZeros",
  ])
    expect(
      b.typeOf(shaderBitcountNode(b, method, b.integer("uint", 0x80000000))),
    ).toBe("uint");
  expect(b.typeOf(shaderMathNode(b, "cos", a))).toBe("vec3");
  expect(b.typeOf(shaderMathNode(b, "clamp", a, 0, 1))).toBe("vec3");
  expect(() => shaderMathNode(b, "dot", a)).toThrow(/unsupported/);
  expect(() => shaderMathNode(b, "mix", a, c)).toThrow(/unsupported/);
  expect(() => shaderMathNode(b, "mix", a)).toThrow(/unsupported/);
  for (const encoding of ["snorm", "unorm"]) {
    const word = shaderPackFloatNode(b, encoding, [0, 0.25, 0.75, 1], "4x8");
    b.output.color = shaderUnpackFloatNode(b, encoding, word, "4x8");
    const graph = b.graph();
    const suffix = encoding === "snorm" ? "Snorm4x8" : "Unorm4x8";
    expect(graph.nodes[word.nodeId].op).toBe("pack" + suffix);
    expect(graph.nodes[graph.color].op).toBe("unpack" + suffix);
  }
  for (const [encoding, layout] of [
    ["float16", "4x8"],
    ["snorm", "8x4"],
    ["constructor", "2x16"],
  ]) {
    expect(() => shaderPackFloatNode(b, encoding, [0, 1], layout)).toThrow(
      /packing/,
    );
    expect(() => shaderUnpackFloatNode(b, encoding, 0, layout)).toThrow(
      /packing/,
    );
  }
  expect(() => shaderPacked4x8IntegerNode(b, "constructor", 1)).toThrow(
    /packed integer/,
  );
  expect(() => shaderOperatorNode(b, "toString", 1, 2)).toThrow(/unknown op/);
});

it("restores nested shader authoring and represents each else-if as a single choice", () => {
  const b = new ShaderGraphBuilder("screen"),
    calls = [];
  const output = shaderFn(b, (outer) => {
    const key = shaderFn(b, () => b.uniform("key", "float"));
    expect(shaderGetCurrentStack()).toBe(outer);
    const branch = shaderIf(key.compare(">", 2), () => {
      calls.push("first");
      return 3;
    });
    branch.recordThen(() => calls.push("recorded"));
    return branch
      .elseIf(key.compare(">", 1), () => {
        calls.push("second");
        return 2;
      })
      .elseValue(() => 1);
  });
  expect(shaderGetCurrentStack()).toBeNull();
  expect(calls).toEqual(["first", "recorded", "second"]);
  b.output.color = b.vec4(output, 0, 0, 1);
  expect(b.graph().nodes.filter((node) => node.op === "choose")).toHaveLength(
    2,
  );
});
