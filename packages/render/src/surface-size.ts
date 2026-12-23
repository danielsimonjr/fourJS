/**
 * Shared validation for `Renderer.resize(width, height, resolution)` (§61).
 *
 * Every backend turns a logical size and a pixel ratio into a drawing-buffer
 * size, and every backend then sizes other storage from it (depth attachments,
 * readback arrays, SVG attributes). One function here gives them the same
 * answer for hostile or accidental values: a non-finite number is refused,
 * a negative one is treated as zero, and a product past
 * {@link MAXIMUM_SURFACE_DIMENSION} is clamped to it.
 */

/**
 * Largest drawing-buffer edge, in device pixels, a renderer will request.
 * Browsers cap a canvas edge at 16384 or 32767 and GPUs commonly cap a texture
 * edge at 16384, so no valid surface is larger.
 */
export const MAXIMUM_SURFACE_DIMENSION = 16384;

/** The sanitized result of {@link resolveSurfaceSize}. */
export interface SurfaceSize {
  /**
   * Logical width, never negative, lowered where needed so that
   * `width * resolution` stays within {@link MAXIMUM_SURFACE_DIMENSION}.
   */
  readonly width: number;
  /** Logical height, under the same rule as `width`. */
  readonly height: number;
  /** Device pixels per logical pixel, never negative. */
  readonly resolution: number;
  /** Integer drawing-buffer width in the range `0…MAXIMUM_SURFACE_DIMENSION`. */
  readonly bufferWidth: number;
  /** Integer drawing-buffer height in the range `0…MAXIMUM_SURFACE_DIMENSION`. */
  readonly bufferHeight: number;
}

function clampEdge(value: number): number {
  return Math.min(MAXIMUM_SURFACE_DIMENSION, Math.max(0, value));
}

function logicalEdge(value: number, ratio: number): number {
  const edge = Math.max(0, value);
  return ratio > 0 ? Math.min(edge, MAXIMUM_SURFACE_DIMENSION / ratio) : edge;
}

/**
 * Validates a requested surface size and computes its drawing-buffer size.
 *
 * @param width logical width
 * @param height logical height
 * @param resolution device pixels per logical pixel
 * @param caller name used in the error message, e.g. `"WebglRenderer.resize"`
 * @throws RangeError if any argument is `NaN` or infinite
 */
export function resolveSurfaceSize(
  width: number,
  height: number,
  resolution: number,
  caller: string,
): SurfaceSize {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(resolution)
  ) {
    throw new RangeError(
      `${caller}: width, height and resolution must be finite numbers; got ${String(width)}, ${String(height)}, ${String(resolution)}.`,
    );
  }
  const ratio = Math.max(0, resolution);
  const logicalWidth = logicalEdge(width, ratio);
  const logicalHeight = logicalEdge(height, ratio);
  return {
    width: logicalWidth,
    height: logicalHeight,
    resolution: ratio,
    bufferWidth: clampEdge(Math.round(logicalWidth * ratio)),
    bufferHeight: clampEdge(Math.round(logicalHeight * ratio)),
  };
}
