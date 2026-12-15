import { expect, it } from "vitest";
import { TSL } from "three/webgpu";
import { ShaderGraphBuilder, shaderTslConstant } from "../src/index.js";

it("matches the scalar constant nodes exported through the WebGPU TSL namespace", () => {
  for (const name of ["EPSILON", "INFINITY", "PI", "HALF_PI", "TWO_PI"]) {
    const b = new ShaderGraphBuilder("screen");
    const scalar = shaderTslConstant(b, name);
    b.output.color = b.vec4(scalar, scalar, scalar, 1);
    expect(b.typeOf(scalar)).toBe(
      TSL[name].getNodeType({ getDataFromNode: () => ({}) }),
    );
    expect(b.graph().nodes[scalar.nodeId]).toMatchObject({
      kind: "constant",
      value: [TSL[name].value],
    });
  }
});
