import { FourError } from "@fourjs/core";
import type { Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { PickableAlphaMask } from "./pick.js";
/**
 * Refuses a malformed {@link PickableAlphaMask} (§85) — a dimension that is
 * not a positive integer, a `data` too short for it, or a `region` outside
 * it. Refused rather than skipped, because a candidate that *asked* for
 * alpha testing and silently fell back to the box would pick texels the
 * author declared transparent; and refused from here — the call that can see
 * the mistake — because the mask is only ever read when its box is hit.
 *
 * @throws FourError `INVALID_APPLICATION_STATE`.
 */
export function assertAlphaMask(mask: PickableAlphaMask, node: Node): void {
  const { width, height, data, region } = mask;
  if (
    !(Number.isInteger(width) && width > 0) ||
    !(Number.isInteger(height) && height > 0) ||
    data.length < width * height * 4
  ) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `§71: malformed alphaMask on "${node.id}" (§85).`,
      { context: { node: node.id, width, height, dataLength: data.length } },
    );
  }
  if (
    region !== undefined &&
    (!(Number.isInteger(region.x) && region.x >= 0) ||
      !(Number.isInteger(region.y) && region.y >= 0) ||
      !(Number.isInteger(region.width) && region.width > 0) ||
      !(Number.isInteger(region.height) && region.height > 0) ||
      region.x + region.width > width ||
      region.y + region.height > height)
  ) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `§71: alphaMask region outside the mask on "${node.id}" (§85).`,
      { context: { node: node.id, region: { ...region }, width, height } },
    );
  }
}

/** Samples a local XY position in the candidate bounds using its existing alpha-mask convention. */
export function samplePickAlpha(
  mask: PickableAlphaMask,
  min: Vector3,
  max: Vector3,
  hitX: number,
  hitY: number,
): boolean {
  const regionX = mask.region?.x ?? 0;
  const regionY = mask.region?.y ?? 0;
  const regionWidth = mask.region?.width ?? mask.width;
  const regionHeight = mask.region?.height ?? mask.height;

  // The entry point, in the candidate's local space — the same
  // parameterization the world-space `hit.point` uses, one transform earlier.
  const extentX = max.x - min.x;
  const extentY = max.y - min.y;
  // A zero-extent axis (a flat sprite's thickness, a degenerate box the
  // caller still gave a mask) reads as 0 rather than dividing to NaN.
  const u = extentX > 0 ? (hitX - min.x) / extentX : 0;
  const v = extentY > 0 ? (hitY - min.y) / extentY : 0;

  // Nearest sample, clamped so the box's far edges land on the last texel
  // rather than one past it (a hit exactly on the max edge has `u = 1`, and
  // float error can put it a hair outside `[0, 1]`).
  const sampleIndex = (value: number, count: number): number =>
    value <= 0 ? 0 : value >= 1 ? count - 1 : Math.floor(value * count);
  const column = regionX + sampleIndex(u, regionWidth);
  const row = regionY + sampleIndex(v, regionHeight);

  const alpha = mask.data[(row * mask.width + column) * 4 + 3] / 255;
  return alpha > (mask.threshold ?? 0);
}
