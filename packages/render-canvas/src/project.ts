/**
 * Projection helpers for the Canvas 2D backend (§48, §7a).
 *
 * Pure arithmetic over `elements` arrays, no allocation per vertex: a vertex
 * goes object space -> clip space through one pre-multiplied
 * `viewProjection * world` matrix, then clip -> viewport pixels. The only
 * convention this file owns is the §48 flip: viewport rectangles are
 * **bottom-left origin, +Y up**; Canvas 2D is top-left, +Y down, so the flip
 * happens here, on the way in, and never leaks into a caller.
 */

import type { PixelRect } from "@fourjs/render";
export { type PixelRect, resolveViewRect } from "@fourjs/render";

/** A projected point: canvas pixels (top-left origin) and clip-space `w`. */
export interface ProjectedPoint {
  x: number;
  y: number;
  w: number;
}

/**
 * Canvas-space top edge of a bottom-left-origin rectangle (the §48 flip).
 */
export function canvasTop(rect: PixelRect, bufferHeight: number): number {
  return bufferHeight - rect.y - rect.height;
}

/**
 * Projects `(x, y, z)` through the column-major matrix `m` into `rect`.
 * `top` is {@link canvasTop} of the rect. Returns `out`; `out.w` is the clip
 * `w`, which callers use to reject points at or behind the eye.
 */
export function projectPoint(
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  rect: PixelRect,
  top: number,
  out: ProjectedPoint,
): ProjectedPoint {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  const inv = w !== 0 ? 1 / w : 0;
  const ndcX = (m[0] * x + m[4] * y + m[8] * z + m[12]) * inv;
  const ndcY = (m[1] * x + m[5] * y + m[9] * z + m[13]) * inv;
  out.x = rect.x + (ndcX * 0.5 + 0.5) * rect.width;
  out.y = top + (1 - (ndcY * 0.5 + 0.5)) * rect.height;
  out.w = w;
  return out;
}
