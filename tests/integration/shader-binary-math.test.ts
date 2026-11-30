import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";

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
