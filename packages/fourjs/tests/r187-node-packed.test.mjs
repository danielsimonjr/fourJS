import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderPackFloatNode,
  shaderUnpackFloatNode,
  shaderPacked4x8IntegerNode,
  shaderBitcountNode,
  shaderBitcastNode,
  shaderConvertNode,
  shaderOperatorNode,
} from "@fourjs/materials";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const word = 0x12345678;
const compact = (source) => source.replace(/\s+/g, "");

function native(graph, expr) {
  const type = graph.typeOf(expr);
  graph.output.color = shaderConvertNode(graph, expr, "vec4");
  const { code } = emitShaderGraphWgsl(graph.graph());
  const terms = [];
  for (const [, name, value] of code.matchAll(/let n(\d+) : [^=]+ = (.*);/g))
    terms[name] = value.replace(/\bn(\d+)\b/g, (_, i) => terms[i]);
  return [type, compact(terms[expr.nodeId])];
}

it("compares bit operations and all r187 float pack/unpack layouts in generated WGSL", () => {
  // Each recording is the type and WGSL expression r187 generates, without spaces.
  for (const [encoding, layout, name] of [
    ["float16", "2x16", "Half2x16"],
    ["snorm", "2x16", "Snorm2x16"],
    ["unorm", "2x16", "Unorm2x16"],
    ["snorm", "4x8", "Snorm4x8"],
    ["unorm", "4x8", "Unorm4x8"],
  ]) {
    const values = layout === "2x16" ? [0.5, 0.75] : [0.5, 0.75, 0.125, 0.25];
    const graph = new ShaderGraphBuilder("screen");
    expect(
      native(graph, shaderPackFloatNode(graph, encoding, values, layout)),
    ).toEqual(reference("pack" + name));
    expect(
      native(
        graph,
        shaderUnpackFloatNode(
          graph,
          encoding,
          graph.integer("uint", word),
          layout,
        ),
      ),
    ).toEqual(reference("unpack" + name));
  }
  const g = new ShaderGraphBuilder("screen"),
    x = g.integer("uint", word);
  expect(native(g, shaderBitcastNode(g, x, "float"))).toEqual(
    reference("bitcast"),
  );
  for (const method of [
    "countOneBits",
    "countLeadingZeros",
    "countTrailingZeros",
  ]) {
    expect(native(g, shaderBitcountNode(g, method, x))).toEqual(
      reference(method),
    );
  }

  // r187 calls the packed_4x8_integer_dot_product builtins where the browser has
  // them. fourJS expands packed integers portably, preserving result types and
  // byte-lane order. Operands come from the nodes' JSON.
  for (const method of [
    "pack4xU8",
    "pack4xI8",
    "pack4xI8Clamp",
    "pack4xU8Clamp",
    "unpack4xI8",
    "unpack4xU8",
    "dot4I8Packed",
    "dot4U8Packed",
  ]) {
    const operand = reference(method);
    const graph = new ShaderGraphBuilder("screen");
    const a = graph.integer(operand.inputType, operand.a);
    const b = operand.b === null ? undefined : graph.integer("uint", operand.b);
    const [actual, term] = native(
      graph,
      shaderPacked4x8IntegerNode(graph, method, a, b),
    );
    expect(actual).toBe(operand.type);
    for (const offset of [0, 8, 16, 24]) expect(term).toContain(offset + "u");
    expect(term.includes("clamp(")).toBe(method.endsWith("Clamp"));
    if (method.startsWith("dot")) expect(term.split("*")).toHaveLength(5);
  }
});

it("refuses unsupported packed encodings and inherited property names", () => {
  const graph = new ShaderGraphBuilder("screen");
  for (const [encoding, layout] of [
    ["float16", "4x8"],
    ["snorm", "8x4"],
    ["constructor", "2x16"],
  ]) {
    expect(() => shaderPackFloatNode(graph, encoding, [0, 1], layout)).toThrow(
      /packing/,
    );
    expect(() => shaderUnpackFloatNode(graph, encoding, 0, layout)).toThrow(
      /packing/,
    );
  }
  expect(() => shaderPacked4x8IntegerNode(graph, "constructor", 1)).toThrow(
    /packed integer/,
  );
  expect(() => shaderOperatorNode(graph, "toString", 1, 2)).toThrow(
    /unknown op/,
  );
});
