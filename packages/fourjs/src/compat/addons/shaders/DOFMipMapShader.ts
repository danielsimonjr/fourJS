import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  createMipDepthOfFieldEffect,
  type RenderTargetTexture,
  type Texture as NativeTexture,
} from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
  resolveNativeTexture,
} from "./typed-shader-descriptor.js";

const graphs = new Map<string, ShaderGraph>();

/** Builds the r187 mip blur over the named color and depth samplers. */
function getGraph(color: string, depth: string): ShaderGraph {
  const key = color + "/" + depth;
  let graph = graphs.get(key);
  if (!graph) {
    const b = new ShaderGraphBuilder("screen");
    const bias = b
      .sampler(depth)
      .swizzle("x")
      .subtract(b.uniform("focus", "float"))
      .abs()
      .multiply(b.uniform("maxBlur", "float"))
      .multiply(2);
    b.output.color = b.vec4(b.sampler(color).bias(bias).swizzle("xyz"), 1);
    graph = b.graph();
    graphs.set(key, graph);
  }
  return graph;
}

function isNative2DTexture(
  value: NativeTexture | RenderTargetTexture | null,
): value is NativeTexture {
  return value !== null && "dimension" in value && value.dimension === "2d";
}

/** Reads a uniform that the pass source does not fill. */
function readInput(
  value: unknown,
  name: string,
): NativeTexture | RenderTargetTexture {
  const texture = resolveNativeTexture(value);
  if (!texture || ("dimension" in texture && texture.dimension !== "2d")) {
    throw new RangeError(
      `DOFMipMapShader requires a native 2D texture in uniforms.${name}.value.`,
    );
  }
  return texture;
}

/**
 * Typed mipmap depth-of-field screen shader backed by `@fourjs/render`. The
 * pass source fills the uniform that `textureID` names. When `textureID` names
 * neither input, the source supplies depth if `tDepth` has no texture. A color
 * input without mipmaps is not blurred.
 */
export const DOFMipMapShader = createTypedShaderDescriptor(
  "DOFMipMapShader",
  {
    tColor: { value: null },
    tDepth: { value: null },
    focus: { value: 1.0 },
    maxblur: { value: 1.0 },
  },
  (uniforms, { textureID }) => {
    const focus = readNumberUniform(uniforms, "focus", 1.0);
    const maxBlur = readNumberUniform(uniforms, "maxblur", 1.0);
    if (textureID === "tColor") {
      return {
        kind: "graph",
        graph: getGraph("source", "tDepth"),
        textures: { tDepth: readInput(uniforms.tDepth?.value, "tDepth") },
        uniforms: { focus, maxBlur },
      };
    }
    const color = readInput(uniforms.tColor?.value, "tColor");
    const sourceIsDepth =
      textureID === "tDepth" || !resolveNativeTexture(uniforms.tDepth?.value);
    if (sourceIsDepth && isNative2DTexture(color)) {
      return createMipDepthOfFieldEffect(color, focus, maxBlur);
    }
    return {
      kind: "graph",
      graph: getGraph("mipColor", sourceIsDepth ? "source" : "tDepth"),
      textures: {
        mipColor: color,
        ...(sourceIsDepth
          ? {}
          : { tDepth: readInput(uniforms.tDepth?.value, "tDepth") }),
      },
      uniforms: { focus, maxBlur },
    };
  },
);
