import type { GlyphAtlas } from "./glyph-atlas.js";

/** A multi-channel signed-distance atlas whose contour is at half intensity. */
export interface MsdfGlyphAtlas extends GlyphAtlas {
  /** Positive distance in atlas texels encoded by a fully saturated channel. */
  readonly distanceRange: number;
}

/**
 * The middle of three values — MSDF's channel combiner.
 *
 * A multi-channel distance field stores, per texel, three signed distances to
 * *different subsets* of the glyph's edge segments. Near a corner the subsets
 * disagree: one channel tracks an edge on the far side of the joint and reports
 * a large value of the wrong sign. Averaging the channels smears that outlier
 * into the result and rounds the corner off; the median discards it, because
 * at least two channels still report distances near the true one. The two CPU
 * gates below are the ones a mean implementation fails:
 *
 * - `medianOfThree(0.2, 0.8, 0.5)` is `0.5`.
 * - `medianOfThree(0.1, 0.2, 0.9)` is `0.2`, while the mean is `0.4`.
 *
 * Expressed with `min`/`max` only — `max(min(a, b), min(max(a, b), c))` — so
 * the same shape compiles as three shader graph nodes (see
 * `SdfTextMaterial`'s `"rgb"` channel path in `@fourjs`'s `sdf-text-material.ts`).
 *
 * @param a - First channel value.
 * @param b - Second channel value.
 * @param c - Third channel value.
 * @returns The middle of the three values.
 */
export function medianOfThree(a: number, b: number, c: number): number {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Math.max(low, Math.min(high, c));
}

/**
 * Packs a precomputed three-channel signed-distance field (MSDF) into the same
 * cells and metrics as an existing glyph layout. Supply three finite distances
 * in atlas texels per texel — interleaved red, green, blue, row-major, bottom
 * row first — where each channel carries the distance to its own subset of the
 * glyph's edges and positive values sit inside the ink. Distances at and beyond
 * ±distanceRange saturate per channel. Include clear space inside each glyph's
 * UV rectangle for the filtered outline, and between rectangles to isolate
 * neighboring glyphs. Glyph IDs, advances and fallback are retained.
 *
 * The contour convention matches {@link ./sdf-atlas.ts!createSdfGlyphAtlas}:
 * a consumer reconstructs the distance as `median(r, g, b) − 0.5` in normalized
 * units, so the zero contour sits at half intensity and the same
 * screen-derivative edge reconstruction applies. Alpha stays fully opaque; the
 * distance lives entirely in the color channels.
 *
 * @param layout - Glyph metrics and UVs for the supplied distance field.
 * @param distances - Row-major, RGB-interleaved signed distances in atlas texels.
 * @param distanceRange - Distance from zero to either encoded channel extreme.
 * @returns The original glyph layout with the median distance encoded in RGBA8.
 */
export function createMsdfGlyphAtlas(
  layout: GlyphAtlas,
  distances: Float32Array,
  distanceRange: number,
): MsdfGlyphAtlas {
  if (!Number.isFinite(distanceRange) || distanceRange <= 0) {
    throw new RangeError("MSDF distanceRange must be finite and positive.");
  }
  if (distances.length !== layout.width * layout.height * 3) {
    throw new RangeError(
      "MSDF requires three signed distances per atlas texel.",
    );
  }
  const data = new Uint8Array((distances.length / 3) * 4);
  for (let texel = 0; texel < distances.length / 3; texel++) {
    data[texel * 4 + 3] = 255;
    for (let channel = 0; channel < 3; channel++) {
      const distance = distances[texel * 3 + channel];
      if (!Number.isFinite(distance)) {
        throw new RangeError("MSDF atlas contains a non-finite distance.");
      }
      const signed = Math.max(-1, Math.min(1, distance / distanceRange));
      data[texel * 4 + channel] = Math.round((signed * 0.5 + 0.5) * 255);
    }
  }
  return Object.freeze({ ...layout, data, distanceRange });
}
