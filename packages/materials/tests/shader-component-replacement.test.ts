import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "../src/index.js";

it("rejects invalid component writes and values before building the replacement", () => {
  for (const type of ["vec2", "vec3", "vec4"] as const) {
    const b = new NodeMaterialBuilder();
    const source = b.uniform("color", type);
    expect(b.typeOf(source.withComponents("yx", source.swizzle("xy")))).toBe(
      type,
    );
    for (const invalid of ["", "xx", "r", "xyzwx"])
      expect(() => source.withComponents(invalid, 1)).toThrow(
        /invalid swizzle assignment/,
      );
    expect(() => source.withComponents("yx", 1)).toThrow(/dimensions differ/);
    expect(() => source.withComponents("x", b.integer("int", 1))).toThrow(
      /dimensions differ/,
    );
    if (type !== "vec4")
      expect(() => source.withComponents("w", 1)).toThrow(
        /invalid swizzle assignment/,
      );
  }
  const b = new NodeMaterialBuilder();
  expect(() => b.constant(1).withComponents("x", 2)).toThrow(
    /floating-point vector/,
  );
  expect(() => b.integer("ivec2", [1, 2]).withComponents("x", 2)).toThrow(
    /floating-point vector/,
  );
});
