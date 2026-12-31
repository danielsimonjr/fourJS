import type { ScissorRect } from "@fourjs/render";
import type { Vector4 } from "./math.js";

/**
 * Convert to bottom-left drawing-buffer pixels before a backend flips Y.
 * Logical pixels use the same fractional DPR truncation as canvas sizing.
 * Camera arrays supply physical pixels and round to the nearest integer.
 */
export function pixels(rect: Vector4, ratio: number, round = Math.floor) {
  const x = round(rect.x * ratio),
    y = round(rect.y * ratio),
    width = round(rect.z * ratio),
    height = round(rect.w * ratio);
  if (![x, y, width, height].every((n) => Math.abs(n) <= 0x7fffffff))
    throw new RangeError(
      "Rectangle exceeds the range of drawing-buffer coordinates.",
    );
  return { x, y, width, height };
}

/** A WebGPU viewport must be entirely inside the active attachment. */
export function assertViewportFits(
  view: ScissorRect,
  width: number,
  height: number,
): void {
  if (!(
    view.x >= 0 &&
    view.y >= 0 &&
    view.width >= 0 &&
    view.height >= 0 &&
    view.x + view.width <= width &&
    view.y + view.height <= height
  ))
    throw new RangeError(
      "WebGPU viewports must fit inside the drawing buffer or active target.",
    );
}
