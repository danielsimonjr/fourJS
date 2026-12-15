import { expect, it, vi } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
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
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { restore } from "./support/restore-r187-node.mjs";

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
  withObservedMethods(
    {
      BitcastNode: "generate generateNodeType",
      BitcountNode: "setup",
      PackFloatNode: "generate generateNodeType",
      Packed4x8IntegerNode:
        "deserialize generate generateNodeType getInputType serialize setup",
      UnpackFloatNode: "generate generateNodeType",
    },
    () => {
      const renderer = new T.WebGPURenderer({
        canvas: { width: 8, height: 8, style: {} },
      });
      renderer.hasFeature = () => true;
      renderer.hasCompatibility = () => true;
      function reference(node) {
        const b = new T.WGSLNodeBuilder(null, renderer);
        b.setShaderStage("fragment");
        const { result } = b.flowStagesNode(node);
        return [node.getNodeType(b), compact(result)];
      }
      const u = S.uint(word);
      for (const [encoding, layout, pack, unpack] of [
        ["float16", "2x16", S.packHalf2x16, S.unpackHalf2x16],
        ["snorm", "2x16", S.packSnorm2x16, S.unpackSnorm2x16],
        ["unorm", "2x16", S.packUnorm2x16, S.unpackUnorm2x16],
        ["snorm", "4x8", S.packSnorm4x8, S.unpackSnorm4x8],
        ["unorm", "4x8", S.packUnorm4x8, S.unpackUnorm4x8],
      ]) {
        const values =
          layout === "2x16" ? [0.5, 0.75] : [0.5, 0.75, 0.125, 0.25];
        const v = layout === "2x16" ? S.vec2(...values) : S.vec4(...values);
        const graph = new ShaderGraphBuilder("screen");
        expect(
          native(graph, shaderPackFloatNode(graph, encoding, values, layout)),
        ).toEqual(reference(pack(v)));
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
        ).toEqual(reference(unpack(u)));
      }
      const g = new ShaderGraphBuilder("screen"),
        x = g.integer("uint", word);
      expect(native(g, shaderBitcastNode(g, x, "float"))).toEqual(
        reference(S.bitcast(u, "float")),
      );
      for (const [method, op] of [
        ["countOneBits", S.countOneBits],
        ["countLeadingZeros", S.countLeadingZeros],
        ["countTrailingZeros", S.countTrailingZeros],
      ]) {
        expect(native(g, shaderBitcountNode(g, method, x))).toEqual(
          reference(op(u)),
        );
      }

      // Exercise the r187 native-language path offline. fourJS expands packed
      // integers portably, preserving result types and byte-lane order.
      vi.stubGlobal("navigator", {
        gpu: {
          wgslLanguageFeatures: new Set(["packed_4x8_integer_dot_product"]),
        },
      });
      try {
        for (const node of [
          S.pack4xU8(S.uvec4(5)),
          S.pack4xI8(S.ivec4(-5)),
          S.pack4xI8Clamp(S.ivec4(500)),
          S.pack4xU8Clamp(S.uvec4(500)),
          S.unpack4xI8(u),
          S.unpack4xU8(u),
          S.dot4I8Packed(u, u),
          S.dot4U8Packed(u, u),
        ]) {
          const copy = restore(node.toJSON());
          expect(copy.method).toBe(node.method);
          const graph = new ShaderGraphBuilder("screen");
          const a = graph.integer(
            copy.getInputType(),
            copy.aNode.value.toArray?.() ?? copy.aNode.value,
          );
          const b = copy.bNode
            ? graph.integer("uint", copy.bNode.value)
            : undefined;
          const [actual, term] = native(
            graph,
            shaderPacked4x8IntegerNode(graph, copy.method, a, b),
          );
          const [expected, call] = reference(copy);
          expect(actual).toBe(expected);
          expect(call.startsWith(copy.method + "(")).toBe(true);
          for (const offset of [0, 8, 16, 24])
            expect(term).toContain(offset + "u");
          expect(term.includes("clamp(")).toBe(copy.method.endsWith("Clamp"));
          if (copy.method.startsWith("dot"))
            expect(term.split("*")).toHaveLength(5);
        }
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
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
