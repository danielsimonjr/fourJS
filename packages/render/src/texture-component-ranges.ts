import { Rectangle2 } from "@fourjs/math";
import type { Texture } from "./texture.js";

/**
 * Marks the enclosing texel rectangle of component ranges in tightly packed
 * 2D data. A partial texel is included in full. An empty list requests a
 * full upload. Ranges remain caller-owned and all are checked before marking.
 */
export function markTextureUpdateRanges(
  texture: Texture,
  ranges: readonly { start: number; count: number }[],
): void {
  if (texture.dimension !== "2d" || !texture.data || texture.levels)
    throw new RangeError("Component ranges require uncompressed 2D CPU data.");
  if (ranges.length === 0) return texture.markDirty();
  const { width, height, format } = texture;
  const channels = format === "r8unorm" ? 1 : format === "rg8unorm" ? 2 : 4;
  let x = width,
    y = height,
    right = 0,
    bottom = 0;
  for (const { start, count } of ranges) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      start < 0 ||
      count < 1 ||
      start + count > width * height * channels
    )
      throw new RangeError("Invalid texture component range.");
    const first = Math.floor(start / channels),
      last = Math.floor((start + count - 1) / channels);
    const row = Math.floor(first / width),
      endRow = Math.floor(last / width);
    x = Math.min(x, row === endRow ? first % width : 0);
    right = Math.max(right, row === endRow ? (last % width) + 1 : width);
    y = Math.min(y, row);
    bottom = Math.max(bottom, endRow + 1);
  }
  texture.markDirty(new Rectangle2(x, y, right - x, bottom - y));
}
