import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

let basicGraph: ShaderGraph | undefined;

function getBasicGraph(): ShaderGraph {
  if (!basicGraph) {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = b.vec4(1, 0, 0, 0.5);
    basicGraph = b.graph();
  }
  return basicGraph;
}

/** Typed constant shader. Writes `vec4(1, 0, 0, 0.5)` to every pixel and reads no input. */
export const BasicShader = createTypedShaderDescriptor(
  "BasicShader",
  {},
  () => ({
    kind: "graph",
    graph: getBasicGraph(),
  }),
);
