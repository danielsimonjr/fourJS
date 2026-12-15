import type { ScissorRect } from "./scissor.js";

/** A viewport rectangle in drawing-buffer pixels, §48 bottom-left origin. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Resolve a raster viewport into caller-owned storage. Round normalized
 * edges so adjacent views meet at the same pixel even on odd-sized targets.
 * Absolute extents are independent pixel counts. Backends own the Y flip.
 */
export function resolveViewRect(
  view: ScissorRect & { readonly normalized?: boolean },
  bufferWidth: number,
  bufferHeight: number,
  out: PixelRect,
): PixelRect {
  // A sum like 0.3 + 0.6 can fall just below 0.9, which would break a
  // half-pixel tie on a five-pixel target. Allow for roundoff at that scale.
  const scale = view.normalized ? 1 + Number.EPSILON : 0;
  const sx = scale ? bufferWidth * scale : 1;
  const sy = scale ? bufferHeight * scale : 1;
  const x = view.x * sx;
  const y = view.y * sy;
  out.x = Math.round(x);
  out.y = Math.round(y);
  // Add back the fractional start discarded by rounding. This computes
  // round(start + span) - round(start) for normalized views.
  out.width = Math.max(
    0,
    Math.round(view.width * sx + (scale ? x - out.x : 0)),
  );
  out.height = Math.max(
    0,
    Math.round(view.height * sy + (scale ? y - out.y : 0)),
  );
  return out;
}
