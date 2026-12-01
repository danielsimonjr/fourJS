import { expect, it } from "vitest";
import { ShaderGraphBuilder, ShaderFunction } from "../src/index.js";

it("preserves exact words through a serialized function and verifies the signed dot result", () => {
  const b = new ShaderGraphBuilder("screen");
  const word = b.integer("uint", 0xfedcba98),
    signed = b.packed("unpack4xI8", word);
  const restored = b.packed("pack4xI8", signed),
    dot = b.packed("dot4I8Packed", word, restored);
  expect(b.typeOf(signed)).toBe("ivec4");
  expect(b.typeOf(restored)).toBe("uint");
  expect(b.typeOf(dot)).toBe("int");
  b.output.color = b.packed("ivec4ToFloat", signed);
  const fn = new ShaderFunction({
    name: "word",
    graph: JSON.parse(JSON.stringify(b.graph())),
    parameters: [],
    result: dot.nodeId,
  });
  const caller = new ShaderGraphBuilder("screen");
  expect(caller.typeOf(fn.call(caller))).toBe("int");
});
it("rejects integer widths, wrong signedness, implicit float inputs and conflicting owners", () => {
  const bad = (
    test: (b: ShaderGraphBuilder) => ReturnType<ShaderGraphBuilder["constant"]>,
  ) => {
    const b = new ShaderGraphBuilder("screen");
    return () => b.typeOf(test(b));
  };
  for (const v of [-1, 4294967296, 0.5])
    expect(bad((b) => b.integer("uint", v))).toThrow(/range/);
  for (const v of [-2147483649, 2147483648])
    expect(bad((b) => b.integer("int", v))).toThrow(/range/);
  expect(bad((b) => b.integer("uvec4", [1, 2]))).toThrow(/4 components/);
  expect(
    bad((b) => b.packed("pack4xI8", b.integer("uvec4", [1, 2, 3, 4]))),
  ).toThrow(/ivec4/);
  expect(bad((b) => b.packed("dot4U8Packed", b.integer("uint", 1), 2))).toThrow(
    /uint words/,
  );
  expect(bad((b) => b.packed("packHalf2x16", 0, 0))).toThrow(/operand count/);
  expect(bad((b) => b.integer("uint", 1).transpose())).toThrow(/matrix/);
  // @ts-expect-error Also reject untyped JSON or JavaScript at runtime.
  expect(bad((b) => b.uniform("word", "uint"))).toThrow(/integer uniforms/);
  expect(
    bad((b) =>
      b.packed(
        "unpack4xU8",
        new ShaderGraphBuilder("screen").integer("uint", 1),
      ),
    ),
  ).toThrow(/different builder/);
});

it("preserves signedness and lane width in bit counts of runtime inputs", () => {
  const b = new ShaderGraphBuilder("screen");
  const input = b.uniform("lanes", "vec3");
  const unsigned = b.packed("toUvec3", input);
  expect(b.typeOf(unsigned.countLeadingZeros())).toBe("uvec3");
  expect(b.typeOf(b.packed("toIvec3", input).countTrailingZeros())).toBe(
    "ivec3",
  );
  expect(b.typeOf(b.integer("uint", 0xffffffff).countOneBits())).toBe("uint");
  expect(() => b.typeOf(input.countOneBits())).toThrow(/integer/);
});

it("preserves bitcast result types in reusable functions and refuses width changes and matrices", () => {
  const b = new ShaderGraphBuilder("screen");
  const result = b.bitcast([-1, 0.25], "ivec2");
  b.output.color = b.vec4(b.bitcast(result, "vec2"), 0, 1);
  const fn = new ShaderFunction({
    name: "bits",
    graph: JSON.parse(JSON.stringify(b.graph())),
    parameters: [],
    result: result.nodeId,
  });
  const other = new ShaderGraphBuilder("screen");
  expect(other.typeOf(fn.call(other))).toBe("ivec2");
  for (const [source, type] of [
    [b.constant(0), "ivec2"],
    [b.constant([1, 2, 3, 4]), "mat2"],
  ] as const)
    expect(() => b.typeOf(b.bitcast(source, type))).toThrow(/equal width/);
});
