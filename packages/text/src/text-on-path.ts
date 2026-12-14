/** §56 glyph placement on a §51 arc-length baseline. */
import type { Path, Point2D } from "@fourjs/geometry";
import type { GlyphAtlas } from "./glyph-atlas.js";
import {
  layoutText,
  type TextQuad,
  type TextLayoutOptions,
} from "./text-layout.js";

/** Standard layout settings plus world-unit controls for the path baseline. */
export interface TextOnPathOptions extends TextLayoutOptions {
  /** Distance added to each glyph origin. Negative values can scroll text off the start. */
  startOffset?: number;
  /** Curve flattening tolerance shared by all path samples. Defaults to Path's tolerance. */
  tolerance?: number;
}

/** A rigid, oriented atlas cell. UVs, cluster and color are in the source quad. */
export interface PathTextGlyph {
  /** Original flat layout quad in world units. */
  readonly quad: TextQuad;
  /** World-unit distance along the baseline including startOffset and shaping offsets. */
  readonly distance: number;
  /** Point on the path before applying local vertical offsets. */
  readonly origin: Point2D;
  /** Unit direction of the baseline at the origin. */
  readonly tangent: Point2D;
  /** Counter-clockwise world corners for (u0,v0), (u1,v0), (u1,v1), (u0,v1). */
  readonly corners: readonly [Point2D, Point2D, Point2D, Point2D];
}

/**
 * Lay out text along a Path. Each glyph follows the tangent at its horizontal
 * origin. Blank advances, shaping offsets, wrapping and span metrics come from
 * layoutText. Later lines follow the same path displaced along its normal.
 *
 * Origins outside [0,length] are omitted, even on a closed path. Cells at
 * either endpoint may overhang. Corners are a frozen snapshot, so changing
 * the path later cannot move the text. Uses Path's same-runtime tier (§33).
 */
export function layoutTextOnPath(
  text: string,
  atlas: GlyphAtlas,
  path: Path,
  options: TextOnPathOptions,
): readonly PathTextGlyph[] {
  const { startOffset = 0, tolerance } = options;
  if (!Number.isFinite(startOffset))
    throw new RangeError("layoutTextOnPath: startOffset must be finite");
  const length = path.length(tolerance);
  if (!(length > 0) || !Number.isFinite(length))
    throw new RangeError(
      "layoutTextOnPath: expected a finite, positive path length",
    );
  const result: PathTextGlyph[] = [];
  // Sample the horizontal origin directly. Subtracting and then restoring
  // a bearing can round an endpoint outside the path and clip a whole glyph.
  const penAtlas = atlas.leftBearing ? { ...atlas, leftBearing: 0 } : atlas;
  const { quads } = layoutText(text, penAtlas, options);
  for (const cell of quads) {
    const distance = startOffset + cell.x0;
    if (distance < 0 || distance > length) continue;
    // Restore the overhang only in local geometry. The drawn height gives
    // the individual scale even for mixed-size bitmap spans.
    const bearing = atlas.leftBearing
      ? atlas.leftBearing *
        ((cell.y1 - cell.y0) / (atlas.ascent + atlas.descent))
      : 0;
    const quad = bearing
      ? Object.freeze({ ...cell, x0: cell.x0 - bearing, x1: cell.x1 - bearing })
      : cell;
    const t = distance / length;
    const origin = Object.freeze(path.pointAt(t, tolerance));
    const tangent = Object.freeze(path.tangentAt(t, tolerance));
    const corner = (x: number, y: number) =>
      Object.freeze({
        x: origin.x + tangent.x * x - tangent.y * y,
        y: origin.y + tangent.y * x + tangent.x * y,
      });
    const left = -bearing;
    const right = quad.x1 - quad.x0 - bearing;
    result.push(
      Object.freeze({
        quad,
        distance,
        origin,
        tangent,
        corners: Object.freeze([
          corner(left, quad.y0),
          corner(right, quad.y0),
          corner(right, quad.y1),
          corner(left, quad.y1),
        ] as const),
      }),
    );
  }
  return Object.freeze(result);
}
