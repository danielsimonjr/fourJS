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

it("validates the width and signedness of bitwise operations", () => {
  const b = new ShaderGraphBuilder("screen");
  const signed = b.integer("ivec2", [-1, 7]),
    unsigned = b.integer("uint", 15);
  const amount = b.integer("uint", 5),
    mask = b.integer("int", 3);
  expect(b.typeOf(signed.bitOr(mask).bitNot().bitAnd(mask).bitXor(mask))).toBe(
    "ivec2",
  );
  expect(b.typeOf(signed.shiftLeft(amount).shiftRight(amount))).toBe("ivec2");
  expect(b.typeOf(unsigned.hash())).toBe("float");
  expect(() => signed.hash()).toThrow(/uint seed/);
  const invalid =
    (make: (graph: ShaderGraphBuilder) => typeof signed) => () => {
      const graph = new ShaderGraphBuilder("screen");
      graph.typeOf(make(graph));
    };
  expect(
    invalid((g) => g.integer("int", -1).bitAnd(g.integer("uint", 1))),
  ).toThrow(/signedness/);
  expect(
    invalid((g) => g.integer("int", 1).shiftLeft(g.integer("int", 1))),
  ).toThrow(/signedness/);
  expect(
    invalid((g) =>
      g.integer("ivec2", [1, 2]).shiftRight(g.integer("uvec3", [3, 2, 1])),
    ),
  ).toThrow(/width/);
  expect(invalid((g) => g.constant(1).bitXor(g.integer("uint", 5)))).toThrow(
    /integer/,
  );
});

it("round-trips exact integer function parameters and distinguishes integer overloads", () => {
  const b = new ShaderGraphBuilder("screen");
  const word = b.integer("uint", 0),
    shifted = b.packed("unpack4xU8", word);
  b.output.color = b.packed("uvec4ToFloat", shifted);
  const definition = {
    name: "bytes",
    graph: b.graph(),
    parameters: ["word"],
    integerParameters: { word: word.nodeId },
    result: shifted.nodeId,
  };
  const fn = new ShaderFunction(definition);
  definition.integerParameters.word = 999;
  const restored = new ShaderFunction(
    JSON.parse(JSON.stringify(fn.definition)),
  );
  const caller = new ShaderGraphBuilder("screen"),
    bits = caller.integer("uint", 0xfedcba98);
  expect(caller.typeOf(restored.call(caller, bits))).toBe("uvec4");
  expect(restored.call(caller, bits)).toBe(restored.call(caller, bits));
  expect(() => ShaderFunction.overload(fn)(caller, 0.5)).toThrow(/compatible/);
  const invalidSlots: Record<string, number>[] = [
    { word: 999 },
    { word: 0.5 },
    { word: shifted.nodeId },
    { word: word.nodeId, again: word.nodeId },
    { "bad-name": word.nodeId },
  ];
  for (const slots of invalidSlots)
    expect(
      () => new ShaderFunction({ ...definition, integerParameters: slots }),
    ).toThrow(/integer parameters/);
});
