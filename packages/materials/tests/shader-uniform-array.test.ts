import { expect, it } from "vitest";
import {
  ShaderUniformArray,
  ShaderGraphBuilder,
  NodeMaterialBuilder,
  ShaderFunction,
} from "../src/index.js";

it("binds and updates float vectors atomically and transfers exact signed/unsigned words", () => {
  const b = new NodeMaterialBuilder();
  const values = new ShaderUniformArray("palette", "vec4", 2);
  b.output.color = values.element(b, b.uniform("index", "float"));
  const m = b.build();
  values.set(m, new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]));
  expect([...m.getUniform("palette_1")]).toEqual([4, 5, 6, 7]);
  expect(() => values.set(m, [8, 9, 10, 11, 12, 13, 14, NaN])).toThrow(
    /finite/,
  );
  expect([...m.getUniform("palette_0")]).toEqual([0, 1, 2, 3]);
  expect(() => values.set(m, [1])).toThrow(/length/);
  for (const [type, n] of [
    ["uint", 4294967295],
    ["int", -1],
  ] as const) {
    const words = new ShaderUniformArray("word", type, 1);
    expect(words.bindings([n])).toEqual({ word_0: [65535], word_hi0: [65535] });
    expect(() => words.set(m, [n])).toThrow(/does not declare/);
    expect(() => words.bindings([n + 0.5])).toThrow(/range/);
    expect(() => words.bindings([type === "uint" ? -1 : 2147483648])).toThrow(
      /range/,
    );
  }
  m.dispose();
});

it("inlines indexed tables in shader functions and validates array shapes", () => {
  const b = new ShaderGraphBuilder();
  const table = new ShaderUniformArray("p", "vec2", 2);
  const value = table.element(b, b.integer("uint", 1));
  b.output.color = b.vec4(value, 0, 1);
  const f = new ShaderFunction({
    name: "readTable",
    graph: b.graph(),
    parameters: ["p_0", "p_1"],
  });
  const dest = new ShaderGraphBuilder();
  expect(dest.typeOf(f.call(dest, [1, 2], [3, 4]))).toBe("vec4");
  expect(() => table.element(b, b.vec2(1, 1))).toThrow(/scalar/);
  const ib = new ShaderGraphBuilder();
  const word = new ShaderUniformArray("word", "ivec2", 1);
  expect(ib.typeOf(word.element(ib, ib.integer("int", 0)))).toBe("ivec2");
  for (const n of [0, 1.5, 1025])
    expect(() => new ShaderUniformArray("x", "float", n)).toThrow(/length/);
  expect(() => new ShaderUniformArray("invalid__id", "float", 1)).toThrow(
    /name/,
  );
  expect(() => new ShaderUniformArray("x", "bad" as "float", 1)).toThrow(
    /type/,
  );
  for (const mode of ["empty", "mixed", "index"]) {
    const c = new ShaderGraphBuilder();
    const list =
      mode === "empty"
        ? []
        : mode === "mixed"
          ? [c.constant(1), c.vec2(0, 0)]
          : [c.constant(1)];
    expect(() =>
      c.typeOf(c.arrayElement(list, mode === "index" ? c.vec2(0, 0) : 0)),
    ).toThrow();
  }
});
