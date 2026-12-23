import { expect, it } from "vitest";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { ShaderGraphBuilder, shaderSwizzleMethod } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const source = [0.125, 0.25, 0.375, 0.5];
const target = [5, 6, 7, 8];
const reference = recorded(import.meta.url);

function nativeValues(method, width, ...params) {
  const b = new ShaderGraphBuilder("screen");
  const expr = shaderSwizzleMethod(
    b,
    source.slice(0, width),
    method,
    ...params,
  );
  expect(b.typeOf(expr)).toBe(`vec${width}`);
  b.output.color =
    width === 4 ? expr : b.vec4(expr, ...Array(4 - width).fill(0));
  return evaluateScreenGraph(b.graph(), {}).slice(0, width);
}

it("compares every generated r187 set and flip method against the typed graph", () => {
  // Lane values read from the constructors three r187's NodeBuilder emits for
  // each generated method on Node.prototype
  const methods = reference("methods"),
    lanes = reference("four lanes per method");
  expect(methods).toHaveLength(2040);
  methods.forEach((method, i) => {
    const width = 4;
    const set = method.startsWith("set");
    const count = method.length - 3;
    const data = target.slice(0, count);
    const expected = Array.from(lanes.slice(i * 4, i * 4 + 4));
    const actual = set
      ? nativeValues(method, width, count === 1 ? data[0] : data)
      : nativeValues(method, width);
    expect(actual, method).toEqual(expected);
  });
});

it("matches the r187 lowering of narrower sources, including absent lanes", () => {
  // SetNode and FlipNode keep the vec2 width in three r187.
  expect(nativeValues("setB", 2, 5)).toEqual([0.125, 0.25]);
  expect(nativeValues("flipT", 2)).toEqual([0.125, 0.75]);
});

it("formats targets like NodeBuilder, with splats, padding and truncation", () => {
  // r187 formats a float as "vec2( x )" for a vec2,
  expect(nativeValues("setRG", 3, 5)).toEqual([5, 5, source[2]]);
  // a vec2 as "vec4( vec3( x, 0.0 ), 1.0 )" for a vec4,
  expect(nativeValues("setXXYZ", 4, [5, 6])).toEqual([5, 6, 0, 1]);
  // and a vec4 as "x.xy" for a vec2.
  expect(nativeValues("setQP", 4, target)).toEqual([...source.slice(0, 3), 5]);
});

it("refuses mixed alphabets, invalid arities, unsupported types and foreign graphs", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const method of [
    "setXR",
    "setXXXXX",
    "set",
    "setX()",
    "setName",
    "setx",
    "__proto__",
    null,
  ])
    expect(() => shaderSwizzleMethod(b, source, method, 1)).toThrow(
      /generated/,
    );
  expect(() => shaderSwizzleMethod(b, source, "setX")).toThrow(/generated/);
  expect(() => shaderSwizzleMethod(b, source, "flipX", 1)).toThrow(/generated/);
  for (const value of [1, b.integer("ivec2", [1, 2]), b.mat2(1)])
    expect(() => shaderSwizzleMethod(b, value, "flipR")).toThrow(/vector/);
  expect(() => shaderSwizzleMethod(b, source, "setR", b.mat2(1))).toThrow(
    /scalar or vector/,
  );
  const other = new ShaderGraphBuilder("screen");
  expect(() =>
    shaderSwizzleMethod(b, source, "setR", other.constant(1)),
  ).toThrow(/different builder/);
});
