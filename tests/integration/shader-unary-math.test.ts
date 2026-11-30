import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

it("preserves scalar and vector widths and emits portable math builtins on both backends", () => {
  for (const op of [
    "sqrt",
    "tan",
    "asin",
    "acos",
    "atan",
    "sign",
    "ceil",
    "trunc",
    "exp",
    "exp2",
    "log",
    "log2",
    "radians",
    "degrees",
  ] as const) {
    const builder = new ShaderGraphBuilder("screen");
    const scalar = builder.unary(op, builder.constant(0.5));
    const vector = builder.unary(op, builder.constant([0.25, 0.5, 0.75]));
    expect(builder.typeOf(scalar)).toBe("float");
    expect(builder.typeOf(vector)).toBe("vec3");
    builder.output.color = builder.vec4(vector, scalar);
    const graph = builder.graph();
    for (const source of [
      emitShaderGraphGlsl(graph).fragment,
      emitShaderGraphWgsl(graph).code,
    ]) {
      expect(source).toContain(op + "(n0)");
      expect(source).toContain(op + "(n2)");
    }
  }
});
