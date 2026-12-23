/**
 * Types for the OpenType-generated MSDF text CPU oracle
 * `opentype-sdf-expected.mjs`.
 */

/** The fixture font, base64-encoded (tests/fixtures/fonts/noto-geometry.ttf). */
export const FONT_BASE64: string;

/** The fixture glyph: a TrueType letter whose stem joints are right angles. */
export const GLYPH_CHARACTER: string;

/** Atlas texels per em the page rasterizes the font at. */
export const PIXELS_PER_EM: number;

/** The atlas distance range the page encodes with, in texels. */
export const MSDF_RANGE: number;

/** Line segments one Bézier flattens into, here and in the generator. */
export const CURVE_SUBDIVISIONS: number;

/** Decodes the embedded base64 font into bytes the generator takes. */
export function decodeFontBytes(): Uint8Array;

/** One point of a flattened glyph contour, in atlas texels. */
export interface TexelPoint {
  readonly x: number;
  readonly y: number;
}

/** One contour flattened to a polyline; the outline closes it implicitly. */
export type TexelContour = readonly TexelPoint[];

/** One straight piece of a flattened contour, the closing edge included. */
export interface TexelSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

/** The middle of three values — the min/max median shape the shader compiles. */
export function medianOfThree(a: number, b: number, c: number): number;

/** Distance a decoded atlas texel carries through the median combine. */
export function medianDistance(channels: number[], range: number): number;

/** The same decode through a mean combine — the excluded implementation. */
export function meanDistance(channels: number[], range: number): number;

/** Screen coverage the material reconstructs from a decoded distance. */
export function coverageFromDistance(distance: number): number;

/**
 * Flattens OpenType path commands to texel contours with the fixed
 * subdivision count, baseline-relative Y-up (§7a).
 */
export function flattenCommands(
  commands: readonly OutlineCommand[],
  scale: number,
  baseline: number,
): TexelContour[];

/** One OpenType path command, as `openTypeGlyphOutline` returns it. */
export interface OutlineCommand {
  readonly type: "M" | "L" | "Q" | "C" | "Z";
  readonly x?: number;
  readonly y?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly x2?: number;
  readonly y2?: number;
}

/** Unsigned distance from a point to one segment. */
export function segmentDistance(
  px: number,
  py: number,
  segment: TexelSegment,
): number;

/** Closes each flattened contour into the segments the oracle measures. */
export function contourSegments(
  contours: readonly TexelContour[],
): TexelSegment[];

/** Whether a point sits inside the closed contours, by nonzero winding. */
export function pointIsInside(
  px: number,
  py: number,
  segments: readonly TexelSegment[],
): boolean;

/** Exact signed distance from a cell-space point to the flattened outline. */
export function trueDistance(
  px: number,
  py: number,
  segments: readonly TexelSegment[],
): number;

/** Spatial index for fast signed-distance and coverage queries on one glyph cell. */
export interface OutlineOracle {
  readonly bounds: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
  readonly stats: {
    distanceQueries: number;
    distanceSegmentVisits: number;
    bruteQueries: number;
  };
  /** Signed distance in cell texel space — same result as `trueDistance`. */
  signedDistance(px: number, py: number): number;
  /** Exact coverage of a cell-space axis-aligned square. */
  coverage(x0: number, y0: number, x1: number, y1: number): number;
}

/** Indexes flattened segments for repeated distance and coverage queries. */
export function createOutlineOracle(
  segments: readonly TexelSegment[],
  width: number,
  height: number,
): OutlineOracle;

/** The oracle's pinned sharp-corner candidate, with its two sentinels. */
export interface SharpCorner {
  readonly vertex: TexelPoint;
  readonly inner: TexelPoint;
  readonly outer: TexelPoint;
  readonly sharpness: number;
  readonly centreDistance: number;
  readonly direction: TexelPoint;
  readonly step: number;
}

/**
 * The outline's sharpest interior vertex whose bisector sentinels stay clear
 * of the contour and inside the cell, preferring vertices near the cell's
 * centre; null when no vertex qualifies.
 */
export function sharpestCorner(
  contours: readonly TexelContour[],
  segments: readonly TexelSegment[],
  cellWidth: number,
  cellHeight: number,
  margin: number,
): SharpCorner | null;

/**
 * The outline's longest axis-aligned straight segment, whose rendered ramp is
 * exactly linear; null when the outline has none.
 */
export function longestAxisAlignedSegment(
  segments: readonly TexelSegment[],
):
  | (TexelSegment & { readonly length: number; readonly vertical: boolean })
  | null;

/**
 * Exact fraction of the cell-space square the outline covers, by scanline
 * integration — no sampling.
 */
export function outlineCoverage(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segments: readonly TexelSegment[],
): number;
