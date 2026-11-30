/** Shared camera vertex expression for a WebGL-convention projection. Specialized
 * once when compiling a reversed-depth camera shader. Light-space shaders stay forward.
 */
export const forwardClipZ = "(clip.z + clip.w) * 0.5";

export const forwardFogZ = "(2.0*position.z-1.0)";

/** Compiles camera depth without subtracting a float32 far-plane value in the vertex shader. */
export function cameraDepthShader(source: string, reversed = false): string {
  return reversed
    ? source
        .replaceAll(forwardClipZ, "clip.z")
        .replaceAll(forwardFogZ, "(1.0-2.0*position.z)")
    : source;
}
