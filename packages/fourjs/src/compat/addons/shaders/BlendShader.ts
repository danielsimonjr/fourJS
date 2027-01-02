import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { createBlendEffect, createCopyEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
  resolveNativeTexture,
} from "./typed-shader-descriptor.js";

let explicitGraph: ShaderGraph | undefined;

/** Blends two declared inputs. Used when the pass source is neither of them. */
function getExplicitGraph(): ShaderGraph {
  if (!explicitGraph) {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = b
      .sampler("tDiffuse1")
      .mix(b.sampler("tDiffuse2"), b.uniform("progress", "float"))
      .multiply(b.uniform("opacity", "float"));
    explicitGraph = b.graph();
  }
  return explicitGraph;
}

/**
 * Typed two-texture blend screen shader backed by `@fourjs/render`. The pass
 * source fills the uniform that `textureID` names. When `textureID` names
 * neither input, the source stands in for an input that has no texture.
 */
export const BlendShader = createTypedShaderDescriptor(
  "BlendShader",
  {
    tDiffuse1: { value: null },
    tDiffuse2: { value: null },
    mixRatio: { value: 0.5 },
    opacity: { value: 1.0 },
  },
  (uniforms, { textureID }) => {
    const opacity = readNumberUniform(uniforms, "opacity", 1.0);
    const progress = readNumberUniform(uniforms, "mixRatio", 0.5);
    const first =
      textureID === "tDiffuse1"
        ? null
        : resolveNativeTexture(uniforms.tDiffuse1?.value);
    const second =
      textureID === "tDiffuse2"
        ? null
        : resolveNativeTexture(uniforms.tDiffuse2?.value);
    if (first && second) {
      return {
        kind: "graph",
        graph: getExplicitGraph(),
        textures: { tDiffuse1: first, tDiffuse2: second },
        uniforms: { progress, opacity },
      };
    }
    // The source is the second input, so the interpolation runs the other way.
    if (first) return createBlendEffect(first, 1 - progress, opacity);
    if (second) return createBlendEffect(second, progress, opacity);
    return createCopyEffect(opacity);
  },
);
