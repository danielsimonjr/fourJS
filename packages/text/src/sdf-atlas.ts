import type { GlyphAtlas } from "./glyph-atlas.js";

/**
 * Maps one signed distance in atlas texels to an 8-bit encoded channel value
 * (0.5 is the zero contour). Shared by {@link createSdfGlyphAtlas} and
 * `createMsdfGlyphAtlas`; not re-exported from the package barrel.
 *
 * @param distance - Signed distance in atlas texels.
 * @param distanceRange - Distance from zero to either encoded extreme.
 */
export function encodeSignedDistanceByte(
  distance: number,
  distanceRange: number,
): number {
  if (!Number.isFinite(distance)) {
    throw new RangeError("SDF atlas contains a non-finite distance.");
  }
  const signed = Math.max(-1, Math.min(1, distance / distanceRange));
  return Math.round((signed * 0.5 + 0.5) * 255);
}

/** A single-channel signed-distance atlas whose contour is at half alpha. */
export interface SdfGlyphAtlas extends GlyphAtlas {
  /** Positive distance in atlas texels encoded by fully opaque alpha. */
  readonly distanceRange: number;
}

/**
 * Packs a precomputed signed-distance field into the same cells and metrics as
 * an existing glyph layout. Supply one finite distance in atlas texels per
 * pixel, bottom row first, positive inside the ink and negative outside.
 * Distances at and beyond ±distanceRange saturate. Include clear space inside
 * each glyph's UV rectangle for the filtered outline, and between rectangles
 * to isolate neighboring glyphs. Glyph IDs, advances and fallback are retained.
 *
 * @param layout - Glyph metrics and UVs for the supplied distance field.
 * @param distances - Row-major signed distances in atlas texels.
 * @param distanceRange - Distance from zero to either encoded extreme.
 * @returns The original glyph layout with distance encoded in RGBA8 alpha.
 */
export function createSdfGlyphAtlas(
  layout: GlyphAtlas,
  distances: Float32Array,
  distanceRange: number,
): SdfGlyphAtlas {
  if (!Number.isFinite(distanceRange) || distanceRange <= 0) {
    throw new RangeError("SDF distanceRange must be finite and positive.");
  }
  if (distances.length !== layout.width * layout.height) {
    throw new RangeError("SDF requires one signed distance per atlas texel.");
  }
  const data = new Uint8Array(distances.length * 4);
  for (let i = 0, j = 0; i < distances.length; i += 1, j += 4) {
    const d = distances[i];
    if (!Number.isFinite(d)) {
      throw new RangeError("SDF atlas contains a non-finite distance.");
    }
    const signed = d / distanceRange;
    data[j] = 255;
    data[j + 1] = 255;
    data[j + 2] = 255;
    data[j + 3] = Math.round(
      ((signed < -1 ? -1 : signed > 1 ? 1 : signed) * 0.5 + 0.5) * 255,
    );
  }
  return Object.freeze({ ...layout, data, distanceRange });
}
