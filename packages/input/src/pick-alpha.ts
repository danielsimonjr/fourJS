import { FourError } from "@fourjs/core";
import type { Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
/**
 * §71's `"pixel"` strategy for the CPU-resident case (RFC 0005 alternative D,
 * adopted): the texels a candidate's visible shape comes from, so a bounds
 * hit can be confirmed — or rejected — by the alpha actually under the point.
 *
 * The common carrier is a §55 sprite: its `TextureSource.data` is already
 * CPU-side RGBA8, so a transparent corner of a quad stops picking **without a
 * renderer, a read-back, or a new package edge** — which is why this tier
 * lives here and the id-buffer tier does not. It composes with the box test
 * rather than replacing it: the box says *where* the ray meets the candidate,
 * the mask says whether that texel is really there.
 *
 * ## Sampling
 *
 * The box entry point's local `x`/`y` are normalized against the box extents
 * to `u`/`v` in `[0, 1]` (an axis of zero extent — a flat sprite's thickness
 * — reads as `0`), then nearest-sampled: `u` maps across
 * {@link PickableAlphaMask.region}'s columns, `v` across its rows, **row 0
 * being the box's −Y edge** — exactly the orientation `texImage2D` gives the
 * same array, so what picks is what shows. The hit is kept when the sampled
 * alpha is strictly greater than {@link PickableAlphaMask.threshold}.
 */
export interface PickableAlphaMask {
  /**
   * Normalized byte texels, tightly packed row-major in the selected format — `TextureSource.data`'s
   * layout, and usually that very array.
   */
  data: Uint8Array | Uint8ClampedArray;
  /** Native normalized byte texture format. R8 and RG8 sample an implicit alpha of one. */
  format?: "r8unorm" | "rg8unorm" | "rgba8unorm";
  /** Width of `data` in texels. A positive integer (§85). */
  width: number;
  /** Height of `data` in texels. A positive integer (§85). */
  height: number;
  /**
   * The sub-rectangle of `data` the candidate's shape shows, in texels —
   * §55's frame, for a sprite that atlases. Absent means all of `data`.
   * Must lie inside `width` × `height` (§85).
   */
  region?: { x: number; y: number; width: number; height: number };
  /**
   * Alpha in `[0, 1]` a texel must **exceed** to count as present. Defaults
   * to `0` — any nonzero alpha picks, which is §71's reading of "pixel-alpha
   * testing"; raise it to ignore soft edges.
   */
  threshold?: number;
}

function integerAtLeast(value: number, minimum: number): boolean {
  return Number.isInteger(value) && value >= minimum;
}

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
    !integerAtLeast(width, 1) ||
    !integerAtLeast(height, 1) ||
    data.length <
      width *
        height *
        (mask.format === "r8unorm" ? 1 : mask.format === "rg8unorm" ? 2 : 4)
  ) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `§71: malformed alphaMask on "${node.id}" (§85).`,
      { context: { node: node.id, width, height, dataLength: data.length } },
    );
  }
  if (
    region !== undefined &&
    (!integerAtLeast(region.x, 0) ||
      !integerAtLeast(region.y, 0) ||
      !integerAtLeast(region.width, 1) ||
      !integerAtLeast(region.height, 1) ||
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

/** Selects the nearest texel, including positions exactly at the far edge and zero-extent axes. */
function texel(
  position: number,
  min: number,
  max: number,
  count: number,
): number {
  if (!(max > min)) return 0;
  return Math.max(
    0,
    Math.min(count - 1, Math.floor(((position - min) / (max - min)) * count)),
  );
}

/** Samples a local XY position in the candidate bounds using its existing alpha-mask convention. */
export function samplePickAlpha(
  mask: PickableAlphaMask,
  min: Vector3,
  max: Vector3,
  hitX: number,
  hitY: number,
): boolean {
  if (mask.format === "r8unorm" || mask.format === "rg8unorm")
    return 1 > (mask.threshold ?? 0);
  const size = mask.region ?? mask;
  const column = (mask.region?.x ?? 0) + texel(hitX, min.x, max.x, size.width);
  const row = (mask.region?.y ?? 0) + texel(hitY, min.y, max.y, size.height);
  const alpha = mask.data[(row * mask.width + column) * 4 + 3] / 255;
  return alpha > (mask.threshold ?? 0);
}
