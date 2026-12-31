import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

let luminosityGraph: ShaderGraph | undefined;

function getLuminosityGraph(): ShaderGraph {
  if (!luminosityGraph) {
    const b = new ShaderGraphBuilder("screen");
    const source = b.sampler("source");
    const luma = source.swizzle("xyz").dot([0.2126, 0.7152, 0.0722]);
    b.output.color = b.vec4(luma, luma, luma, source.swizzle("w"));
    luminosityGraph = b.graph();
  }
  return luminosityGraph;
}

/** Typed grayscale Rec. 709 luminosity screen shader backed by `@fourjs/materials`. */
export const LuminosityShader = createTypedShaderDescriptor(
  "LuminosityShader",
  {
    tDiffuse: { value: null as unknown },
  },
  () => ({
    kind: "graph",
    graph: getLuminosityGraph(),
  }),
);
