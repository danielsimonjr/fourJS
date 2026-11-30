import { GL, type WebglContext } from "./gl-program.js";

/** Switches triangle winding and culling between draw states. Zero restores the double-sided CCW baseline. */
export function applyGlFace(
  gl: WebglContext,
  previous: number,
  next: number,
): number {
  if (previous === next) return next;
  if (previous >= 3 !== next >= 3) gl.frontFace(next >= 3 ? 0x0900 : GL.CCW);
  const oldCull = previous % 3,
    cull = next % 3;
  if (!oldCull && cull) gl.enable(GL.CULL_FACE);
  if (oldCull && !cull) gl.disable(GL.CULL_FACE);
  if ((oldCull === 2) !== (cull === 2))
    gl.cullFace?.(cull === 2 ? 0x0404 : 0x0405);
  return next;
}
