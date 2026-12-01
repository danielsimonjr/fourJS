import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";

it("retains earlier snapshots across a sequence of prefix and postfix updates", () => {
  const b = new ShaderGraphBuilder("screen");
  const source = b.uniform("start", "float");
  const local = b.variable(source);
  const first = local.increment();
  const afterFirst = local.value;
  const second = local.incrementBefore();
  const third = local.decrement();
  const last = local.decrementBefore();
  expect(b.typeOf(first)).toBe("int");
  expect(b.typeOf(third)).toBe("int");
  expect(local.value).toBe(last);
  b.output.color = b.vec4(source, afterFirst, second, last);
  const nodes = b.graph().nodes;
  expect(nodes[second.nodeId]).toMatchObject({
    kind: "binary",
    left: afterFirst.nodeId,
    op: "add",
  });
  expect(nodes[last.nodeId]).toMatchObject({ kind: "binary", op: "subtract" });
});

it("keeps integer lanes exact and captures the first prior lane", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const type of [
    "uint",
    "int",
    "uvec2",
    "ivec2",
    "uvec3",
    "ivec4",
  ] as const) {
    const lanes = type.endsWith("int") ? 1 : Number(type.slice(-1));
    const value = b.integer(
      type,
      Array(lanes).fill(type.startsWith("u") ? 0xfffffffe : -2147483648),
    );
    const local = b.variable(value);
    expect(b.typeOf(local.incrementBefore())).toBe(type);
    expect(b.typeOf(local.decrement())).toBe("int");
    if (lanes > 1)
      expect(b.typeOf(local.value.swizzle("yx"))).toBe(
        type.startsWith("u") ? "uvec2" : "ivec2",
      );
  }
  expect(() => b.variable(b.uniform("matrix", "mat2"))).toThrow(
    /scalar or vector/,
  );
  expect(() => b.variable(new ShaderGraphBuilder().constant(1))).toThrow(
    /different builder/,
  );
});
