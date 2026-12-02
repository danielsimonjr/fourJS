import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  shaderBitcastNode,
  shaderBitcountNode,
  shaderConditionalNode,
  shaderMathNode,
  shaderOperatorNode,
  shaderPackFloatNode,
  shaderPacked4x8IntegerNode,
  shaderTslConstant,
  shaderUnpackFloatNode,
} from "../src/index.js";

describe("shader math node helpers", () => {
  it("composes graphs that mirror r187 Math/Operator/Conditional/Bitcast/Bitcount nodes", () => {
    const builder = new NodeMaterialBuilder();
    const angle = builder.uniform("angle", "float");
    const va = builder.uniform("va", "vec2");
    const vb = builder.uniform("vb", "vec2");
    const sum = shaderOperatorNode(builder, "+", angle, builder.constant(2));
    const branch = shaderConditionalNode(
      builder,
      angle.compare(">", builder.constant(0)),
      builder.vec3(1, 0, 0),
      builder.vec3(0, 1, 0),
    );
    const trig = shaderMathNode(builder, "sin", angle);
    const dotted = shaderMathNode(builder, "dot", va, vb);
    const blended = shaderMathNode(
      builder,
      "smoothstep",
      builder.constant(0),
      builder.constant(1),
      angle,
    );
    expect(shaderMathNode(builder, "tan", angle).nodeId).toBeDefined();
    expect(shaderMathNode(builder, "reflect", va, vb).nodeId).toBeDefined();
    const edge = builder.constant(0.25);
    const sample = builder.constant(0.8);
    const stepped = shaderMathNode(builder, "step", edge, sample);
    const cast = shaderBitcastNode(
      builder,
      builder.integer("uint", 0x3f800000),
      "float",
    );
    const ones = shaderBitcountNode(
      builder,
      "countOneBits",
      builder.integer("uint", 15),
    );
    builder.output.color = builder.vec4(
      trig,
      dotted,
      sum,
      cast.add(shaderMathNode(builder, "length", branch)),
    );
    const stepNode = builder.graph().nodes[stepped.nodeId];
    expect(stepNode).toMatchObject({
      kind: "binary",
      op: "step",
      left: edge.nodeId,
      right: sample.nodeId,
    });
    expect(blended.nodeId).toBeDefined();
    const material = builder.build();
    expect(material.graph.nodes.length).toBeGreaterThan(10);
    expect(builder.typeOf(ones)).toBe("uint");
  });

  it("packs and unpacks float and packed integer lanes", () => {
    const builder = new ShaderGraphBuilder("screen");
    const half = shaderPackFloatNode(
      builder,
      "float16",
      builder.constant([1, -1]),
    );
    const snorm4 = shaderPackFloatNode(
      builder,
      "snorm",
      builder.constant([0.25, -0.5, 0, 1]),
      "4x8",
    );
    const unpacked = shaderUnpackFloatNode(
      builder,
      "float16",
      builder.integer("uint", 0x3e00c000),
    );
    const unorm = shaderUnpackFloatNode(
      builder,
      "unorm",
      builder.integer("uint", 0xffff4000),
    );
    const unorm4 = shaderUnpackFloatNode(
      builder,
      "unorm",
      builder.integer("uint", 0xff128ca7),
      "4x8",
    );
    const dot = shaderPacked4x8IntegerNode(
      builder,
      "dot4U8Packed",
      builder.integer("uint", 0xf5ed73a7),
      builder.integer("uint", 0x82f18709),
    );
    const pack = shaderPacked4x8IntegerNode(
      builder,
      "pack4xU8",
      builder.integer("uvec4", [1, 2, 3, 4]),
    );
    expect(builder.typeOf(half)).toBe("uint");
    expect(builder.typeOf(unpacked)).toBe("vec2");
    expect(builder.typeOf(dot)).toBe("uint");
    expect(builder.typeOf(unorm4)).toBe("vec4");
    builder.output.color = builder.vec4(
      builder.packed("uintToFloat", half),
      unorm.swizzle("x"),
      builder.packed("uintToFloat", dot),
      builder.packed("uintToFloat", snorm4).divide(1e6),
    );
    expect(builder.typeOf(pack)).toBe("uint");
    expect(unorm4.nodeId).toBeDefined();
    expect(builder.graph().nodes.length).toBeGreaterThan(8);
  });

  it("injects each r187 tsl numeric constant into the graph", () => {
    for (const name of [
      "EPSILON",
      "INFINITY",
      "PI",
      "HALF_PI",
      "PI2",
      "TWO_PI",
    ] as const) {
      const builder = new ShaderGraphBuilder("screen");
      const value = shaderTslConstant(builder, name);
      builder.output.color = builder.vec4(value, value, value, 1);
      expect(builder.typeOf(value)).toBe("float");
      expect(builder.graph().nodes.length).toBeGreaterThan(1);
    }
  });

  it("rejects unsupported math and operator codes", () => {
    const builder = new ShaderGraphBuilder("screen");
    expect(() =>
      shaderMathNode(builder, "missing", builder.constant(1)),
    ).toThrow(/unsupported method/);
    expect(() =>
      shaderOperatorNode(
        builder,
        "??",
        builder.constant(1),
        builder.constant(2),
      ),
    ).toThrow(/unknown op/);
  });
});
