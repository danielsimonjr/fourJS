import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Default color attachment name for {@link shaderViewportTexture}. */
export const SHADER_VIEWPORT_COLOR_SAMPLER = "viewportColor";
/**
 * Depth attachment sampler for {@link shaderViewportDepthTexture}. Screen passes
 * must set `sourceDepth: true` on the effect descriptor.
 */
export const SHADER_VIEWPORT_DEPTH_SAMPLER = "sourceDepth";
/** Shared framebuffer color name for {@link shaderViewportSharedTexture}. */
export const SHADER_VIEWPORT_SHARED_SAMPLER = "viewportShared";

/** Normalized destination UV, matching r187 `screenUV` in screen graphs. */
export function shaderScreenUv(b: ShaderGraphBuilder): ShaderExpression {
  return b.screenCoordinate().divide(b.screenSize());
}

function sampleViewport(
  b: ShaderGraphBuilder,
  sampler: string,
  uv: ShaderOperand | undefined,
  level: ShaderOperand | undefined,
): ShaderExpression {
  const sample = b.sampler(sampler, uv ?? shaderScreenUv(b));
  return level === undefined ? sample : sample.level(level);
}

/**
 * Samples a copied viewport color attachment at `screenUV` by default.
 * Mirrors r187 `viewportTexture` and `ViewportTextureNode`.
 */
export function shaderViewportTexture(
  b: ShaderGraphBuilder,
  uv?: ShaderOperand,
  level?: ShaderOperand,
): ShaderExpression {
  return sampleViewport(b, SHADER_VIEWPORT_COLOR_SAMPLER, uv, level);
}

/**
 * Samples a shared viewport color attachment. The binding must use
 * {@link SHADER_VIEWPORT_SHARED_SAMPLER}; sampling matches {@link shaderViewportTexture}.
 */
export function shaderViewportSharedTexture(
  b: ShaderGraphBuilder,
  uv?: ShaderOperand,
  level?: ShaderOperand,
): ShaderExpression {
  return sampleViewport(b, SHADER_VIEWPORT_SHARED_SAMPLER, uv, level);
}

/**
 * Samples a copied viewport depth attachment. Mirrors r187 `viewportDepthTexture`
 * and `ViewportDepthTextureNode`.
 */
export function shaderViewportDepthTexture(
  b: ShaderGraphBuilder,
  uv?: ShaderOperand,
  level?: ShaderOperand,
): ShaderExpression {
  return sampleViewport(b, SHADER_VIEWPORT_DEPTH_SAMPLER, uv, level);
}

/**
 * Samples a viewport color attachment with an explicit mip level.
 * Supply a texture whose mip chain was populated before the draw.
 * Mirrors r187 `viewportMipTexture`.
 */
export function shaderViewportMipTexture(
  b: ShaderGraphBuilder,
  uv?: ShaderOperand,
  level?: ShaderOperand,
): ShaderExpression {
  return shaderViewportTexture(b, uv, level);
}

/**
 * Samples the opaque-pass viewport color attachment. Mirrors r187
 * `viewportOpaqueMipTexture`, which returns the mipmap singleton's
 * `sample(uv)`. That r187 helper ignores its level argument because
 * `TextureNode.sample` only accepts uv. Pass `level` here when the caller
 * needs an explicit mip of the same attachment.
 */
export function shaderViewportOpaqueMipTexture(
  b: ShaderGraphBuilder,
  uv?: ShaderOperand,
  level?: ShaderOperand,
): ShaderExpression {
  return shaderViewportMipTexture(b, uv, level);
}
