import { expect, it } from "vitest";
import { ShaderGraphBuilder, shaderTslConstant } from "../src/index.js";

it("matches the scalar constant nodes exported through the WebGPU TSL namespace", () => {
  // Every one is a float node in three r187.
  for (const [name, value] of [
    ["EPSILON", 1e-6],
    ["INFINITY", 1e6],
    ["PI", Math.PI],
    ["HALF_PI", Math.PI / 2],
    ["TWO_PI", Math.PI * 2],
  ]) {
    const b = new ShaderGraphBuilder("screen");
    const scalar = shaderTslConstant(b, name);
    b.output.color = b.vec4(scalar, scalar, scalar, 1);
    expect(b.typeOf(scalar)).toBe("float");
    expect(b.graph().nodes[scalar.nodeId]).toMatchObject({
      kind: "constant",
      value: [value],
    });
  }
});
