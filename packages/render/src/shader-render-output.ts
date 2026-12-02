import {
  shaderConvertColorSpace,
  shaderPremultiplyAlpha,
  shaderUnpremultiplyAlpha,
  type ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "@fourjs/materials";
import {
  shaderToneMapping,
  type ShaderToneMappingOperator,
} from "./shader-tone-mapping.js";

/** Options for {@link shaderRenderOutput}, aligned with r187 `RenderOutputNode`. */
export interface ShaderRenderOutputOptions {
  /** When omitted, tone mapping is skipped. */
  readonly toneMapping?: ShaderToneMappingOperator | null;
  /** When `"srgb"`, converts working RGB to sRGB before returning. */
  readonly outputColorSpace?: string | null;
  /** When true (default), unpremultiplies before tone mapping and premultiplies after. */
  readonly premultipliedAlpha?: boolean;
  readonly exposure?: ShaderOperand;
}

/**
 * Applies r187 `RenderOutputNode` tone mapping and output color-space
 * conversion inside a screen graph.
 */
export function shaderRenderOutput(
  b: ShaderGraphBuilder,
  color: ShaderExpression,
  options: ShaderRenderOutputOptions = {},
): ShaderExpression {
  const premultipliedAlpha = options.premultipliedAlpha ?? true;
  const toneMapping = options.toneMapping ?? "none";
  const outputColorSpace = options.outputColorSpace ?? null;
  let rgba = b.vec4(color.swizzle("xyz"), color.swizzle("w").saturate());
  if (premultipliedAlpha) {
    rgba = shaderUnpremultiplyAlpha(b, rgba);
  }
  if (toneMapping !== "none") {
    // Screen effects have no draw-hook exposure binding; default matches
    // renderer `toneMappingExposure === 1` (r187 `RenderOutputNode`).
    rgba = shaderToneMapping(b, rgba, toneMapping, options.exposure ?? 1);
  }
  if (outputColorSpace === "srgb") {
    rgba = shaderConvertColorSpace(b, rgba, { target: "srgb" });
  }
  if (premultipliedAlpha) {
    rgba = shaderPremultiplyAlpha(b, rgba);
  }
  return rgba;
}
