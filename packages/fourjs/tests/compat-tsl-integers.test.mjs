import { expect, it } from "vitest";
import { ShaderGraphBuilder, shaderConvertNode } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Tsl from "../src/compat/tsl.js";

const { int, uint, float, mat2, vec2, vec3, vec4, ...T } = Tsl;
const reference = recorded(
  new URL("./r187-node-packed.test.mjs", import.meta.url),
);
const word = 0x12345678;

function build(value) {
  const b = new ShaderGraphBuilder("screen");
  const expr = value.build(b);
  const type = b.typeOf(expr);
  b.output.color = shaderConvertNode(b, expr, "vec4");
  const graph = b.graph();
  const { code } = emitShaderGraphWgsl(graph);
  const { fragment } = emitShaderGraphGlsl(graph);
  // Expand the temporary names in the generated expression for the recordings.
  const terms = [];
  for (const [, id, term] of code.matchAll(/let n(\d+) : [^=]+ = (.*);/g))
    terms[id] = term
      .replace(/\bn(\d+)\b/g, (_, n) => terms[n])
      .replace(/\s/g, "");
  return {
    type,
    graph,
    fragment,
    term: terms[expr.nodeId],
    result: graph.nodes[expr.nodeId],
  };
}

it("matches recorded r187 bit counts, bitcast and normalized or half-float layouts", () => {
  const check = (name, value) => {
    const { type, term } = build(value);
    expect([type, term]).toEqual(reference(name));
  };
  for (const name of [
    "countLeadingZeros",
    "countTrailingZeros",
    "countOneBits",
  ])
    check(name, T[name](word));
  check("bitcast", T.bitcast(uint(word), "float"));
  for (const layout of [
    "Half2x16",
    "Snorm2x16",
    "Unorm2x16",
    "Snorm4x8",
    "Unorm4x8",
  ]) {
    const x = layout.endsWith("x8")
      ? vec4(0.5, 0.75, 0.125, 0.25)
      : vec2(0.5, 0.75);
    check("pack" + layout, T["pack" + layout](x));
    check("unpack" + layout, T["unpack" + layout](word));
  }
});

it("uses the recorded signedness, operands and byte order of all packed integer operations", () => {
  for (const name of [
    "pack4xI8",
    "pack4xI8Clamp",
    "pack4xU8",
    "pack4xU8Clamp",
    "unpack4xI8",
    "unpack4xU8",
    "dot4I8Packed",
    "dot4U8Packed",
  ]) {
    const { type, inputType, a, b } = reference(name);
    const x = Array.isArray(a) ? T[inputType](...a) : a;
    const actual = build(b === null ? T[name](x) : T[name](x, b));
    expect(actual.type).toBe(type);
    expect(actual.result.op).toBe(name);
    expect(actual.graph.nodes[0]).toMatchObject({
      type: inputType,
      value: [a].flat(),
    });
    for (const offset of [0, 8, 16, 24])
      expect(actual.term).toContain(offset + "u");
    expect(actual.term.includes("clamp(")).toBe(name.endsWith("Clamp"));
    if (b !== null) expect(actual.term.split("*")).toHaveLength(5);
  }
});

it("keeps scalar and vector predicates usable as numeric graph values", () => {
  const sample = (value) => evaluateScreenGraph(build(value).graph, {});
  expect(sample(T.bool())).toEqual([0, 0, 0, 0]);
  expect(sample(T.bool(-0.25))).toEqual([1, 1, 1, 1]);
  expect(sample(T.bvec2())).toEqual([0, 0, 0, 1]);
  expect(sample(T.bvec3(true))).toEqual([1, 1, 1, 1]);
  expect(sample(T.bvec4(false, vec2(0, -3), true))).toEqual([0, 0, 1, 1]);
  expect(build(T.bvec3(T.ivec2(-1, 0), uint(3))).type).toBe("vec3");
});

it("preserves all 32 bits through integer constructors, sign changes, and mixed vector joins", () => {
  for (const n of [2, 3, 4]) {
    const i = T["ivec" + n],
      u = T["uvec" + n];
    expect(build(i()).result.value).toEqual(Array(n).fill(0));
    expect(build(i(-4.9)).result.value).toEqual(Array(n).fill(-4));
    expect(build(u(-1)).result.value).toEqual(Array(n).fill(0xffffffff));
    expect(build(i(u(0xff000001))).result.kind).toBe("bitcast");
    expect(build(u(u(0xffffffff))).result.kind).toBe("constant");
    expect(build(T.countOneBits(i(1))).type).toBe("ivec" + n);
    expect(build(u(uint(0xffffffff))).term).toContain("4294967295u");
  }
  const pair = T.uvec2(T.uvec3(99, 1, 0));
  expect(build(pair).result.pattern).toBe("xy");
  const mixed = build(T.uvec4(pair, int(-1), 0xfe000001));
  expect(mixed.type).toBe("uvec4");
  expect(mixed.term).toContain("4261412865u");
  expect(mixed.term).not.toContain("f32");
  const masks = mixed.graph.nodes.filter(
    (x) => x.type === "uvec4" && x.kind === "constant",
  );
  expect(masks.map((mask) => mask.value.indexOf(0xffffffff))).toEqual([
    0, 1, 2, 3,
  ]);
  expect(build(T.ivec4(T.ivec2(2, 3))).term).toContain("1i");
  expect(build(T.ivec2(float(2), true)).type).toBe("ivec2");
  expect(build(T.uvec3(vec3(1.5, 2, 3))).result.op).toBe("toUvec3");
});

it("reinterprets float and integer scalar and vector bits on both backends", () => {
  for (const [name, x, expected] of [
    ["floatBitsToInt", vec2(1, 2), "ivec2"],
    ["floatBitsToUint", vec4(3), "uvec4"],
    ["intBitsToFloat", T.ivec3(-7), "vec3"],
    ["uintBitsToFloat", T.uvec2(0x3f800000), "vec2"],
    ["intBitsToFloat", -2147483647, "float"],
    ["uintBitsToFloat", 0x3f800001, "float"],
    ["floatBitsToInt", 0.5, "int"],
  ]) {
    const { result, term, fragment } = build(T[name](x));
    expect(result).toMatchObject({ kind: "bitcast", type: expected });
    expect(term).toContain("bitcast<");
    expect(fragment).toContain(name + "(");
  }
  expect(build(T.bitcast(T.ivec4(1), "uvec4")).type).toBe("uvec4");
});

it("captures both operands, integer vectors, bit conversions, predicates and hash seeds before later assignment", () => {
  const x = uint(1234567).toVar(),
    y = uint(7654321).toVar();
  const ops = [
    T.hash(x),
    T.countOneBits(x),
    T.uintBitsToFloat(x),
    T.unpackHalf2x16(x),
    T.uvec2(x, y),
    T.bvec2(x, y),
    T.dot4I8Packed(x, y),
  ];
  x.assign(uint(90));
  y.assign(uint(99));
  for (const [i, op] of ops.entries()) {
    const { term } = build(op);
    expect(term).toContain("1234567u");
    if (i >= 4) expect(term).toContain("7654321u");
  }
  const hash = build(T.hash(0));
  expect(hash.type).toBe("float");
  for (const n of [747796405, 2891336453, 28, 4, 277803737, 22])
    expect(hash.term).toContain(n + "u");
  expect(hash.result.op).toBe("multiply");
  expect(hash.graph.nodes[hash.result.right].value).toEqual([2 ** -32]);
});

it("rejects invalid lane counts, non-graph inputs, matrices, incompatible bitcasts and packing types", () => {
  expect(() => T.ivec2(1, 2, 3)).toThrow(/Too many/);
  expect(() => T.uvec2("1", 2)).toThrow(/operand/);
  expect(() => build(T.uvec3(uint(1), 2))).toThrow(/3 lanes/);
  expect(() => build(T.ivec2(mat2()))).toThrow(/scalars or vectors/);
  expect(() => build(T.bitcast(vec2(), "ivec4"))).toThrow(/width/);
  expect(() => build(T.bitcast(0, "constructor"))).toThrow(/bitcast/);
  expect(() => build(T.pack4xU8(T.ivec4(1)))).toThrow(/uvec4/);
  expect(() => build(T.packHalf2x16(vec3()))).toThrow(/vec2/);
  expect(() => build(T.countOneBits(float(2)))).toThrow(/integer/);
});
