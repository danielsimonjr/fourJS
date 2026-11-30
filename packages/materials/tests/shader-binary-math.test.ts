import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";

it("broadcasts either scalar operand and rejects inconsistent vector widths and matrices", () => {
  for (const op of ["pow", "mod", "atan2"] as const) {
    const b = new ShaderGraphBuilder("screen");
    for (const [value, type] of [
      [1, "float"],
      [[1, 2], "vec2"],
      [[1, 2, 3], "vec3"],
      [[1, 2, 3, 4], "vec4"],
    ] as const) {
      const x = b.constant(value);
      for (const pair of [
        [x, 1],
        [b.constant(1), x],
        [x, x],
      ] as const)
        expect(b.typeOf(b.binary(op, pair[0], pair[1]))).toBe(type);
    }
    for (const kind of ["vector", "matrix"]) {
      const invalid = new ShaderGraphBuilder("screen");
      const left =
        kind === "vector"
          ? invalid.constant([1, 2])
          : invalid.uniform("matrix", "mat3");
      const bad = left[op]([1, 2, 3]);
      expect(() => invalid.typeOf(bad)).toThrow(/cannot combine/);
    }
  }
});

it("checks the result shape and operand dimensions of geometric operations", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const tuple of [
    [1, 2],
    [1, 2, 3],
    [1, 2, 3, 4],
  ]) {
    const v = b.constant(tuple);
    expect(b.typeOf(v.reflect(v))).toBe("vec" + tuple.length);
    expect(b.typeOf(v.distance(v))).toBe("float");
  }
  expect(b.typeOf(b.constant(1).distance(2))).toBe("float");
  expect(b.typeOf(b.constant([1, 2, 3]).cross([4, 5, 6]))).toBe("vec3");
  for (const op of ["distance", "reflect", "cross"] as const) {
    for (const bad of ["width", "matrix"]) {
      const invalid = new ShaderGraphBuilder("screen");
      const left =
        bad === "width"
          ? invalid.constant([1, 2])
          : invalid.uniform("m", "mat3");
      expect(() => invalid.typeOf(left[op]([1, 2, 3]))).toThrow(op);
    }
  }
});
