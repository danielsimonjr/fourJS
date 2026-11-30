import type { RenderTarget } from "./render-target.js";

/** Paired GLSL ES 3.00 and WGSL fragments for one full-screen draw. Color outputs use consecutive locations starting at zero. */
export interface AttachmentShader {
  /** Optional mesh vertex stages. Position, normal, and UV inputs occupy locations 0, 1, and 2. WGSL uses entry point vs. */
  readonly meshVertex?: { readonly glsl: string; readonly wgsl: string };
  /** Complete fragment shader with a main function. The vertex shader supplies bottom-left-origin `in vec2 uv`. */
  readonly glsl: string;
  /** Fragment module with `@fragment fn fs`. Location zero supplies bottom-left-origin vec2f UVs. */
  readonly wgsl: string;
}

/** Validates a portable MRT framebuffer with matching raster sample counts before either backend allocates or submits work. */
export function validateColorAttachments(
  targets: readonly RenderTarget[],
): void {
  if (targets.length < 1 || targets.length > 4)
    throw new RangeError("A color pass requires one to four attachments.");
  if (new Set(targets).size !== targets.length)
    throw new RangeError("Duplicate color attachment.");
  const { width, height } = targets[0];
  for (const target of targets) {
    if (target.samples !== targets[0].samples)
      throw new RangeError(
        "Color attachments must have matching sample counts.",
      );
    if (target.disposed || target.width !== width || target.height !== height)
      throw new RangeError(
        "Color attachments must be live and have matching dimensions.",
      );
    if (target.format !== "rgba8" && target.format !== "rgba16float")
      throw new RangeError(
        "Color attachment format must be rgba8 or rgba16float.",
      );
  }
}
