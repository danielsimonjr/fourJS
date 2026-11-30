import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";
import type { Texture } from "./texture.js";

let redDepth: ShaderGraph | undefined, attachedDepth: ShaderGraph | undefined;
function mipBlur(depthSampler: string): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const depth = b.sampler(depthSampler).swizzle("x");
  const bias = depth
    .subtract(b.uniform("focus", "float"))
    .abs()
    .multiply(b.uniform("maxBlur", "float"))
    .multiply(2);
  const rgb = b.sampler("mipColor").bias(bias).swizzle("xyz");
  b.output.color = b.vec4(rgb, 1);
  return b.graph();
}

/** Uses red-channel depth (or the source depth attachment) to bias derivative-selected color mip levels. Focus and depth share a normalized depth convention. */
export function createMipDepthOfFieldEffect(
  color: Texture,
  focus = 1,
  maxBlur = 1,
  useDepthAttachment = false,
): GraphEffect {
  if (
    color.dimension !== "2d" ||
    !Number.isFinite(focus) ||
    !Number.isFinite(maxBlur)
  )
    throw new RangeError(
      "Mip depth of field requires a 2D color texture and finite focus and blur.",
    );
  return {
    kind: "graph",
    sourceDepth: useDepthAttachment,
    graph: useDepthAttachment
      ? (attachedDepth ??= mipBlur("sourceDepth"))
      : (redDepth ??= mipBlur("source")),
    uniforms: { focus, maxBlur },
    textures: { mipColor: color },
  };
}
