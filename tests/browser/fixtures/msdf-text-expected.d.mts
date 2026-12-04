/**
 * Types for the multi-channel text CPU oracle `msdf-text-expected.mjs`.
 */

/** The fixture L's two rectangles and their overlap, `[x0, y0, x1, y1]`. */
export const L_STEM: readonly [number, number, number, number];
export const L_FOOT: readonly [number, number, number, number];
export const L_JOINT: readonly [number, number, number, number];

/** One directed outline edge: an `[x, y]` endpoint pair. */
export type Edge = readonly [
  readonly [number, number],
  readonly [number, number],
];

/** The fixture L's six counter-clockwise outline edges. */
export const L_EDGES: readonly Edge[];

/** Distance the fixture uses everywhere outside the glyph's cell. */
export const OUTSIDE_DISTANCE: number;

/** The atlas distance range the fixture encodes with, in texels. */
export const MSDF_RANGE: number;

/** Signed distance to one directed edge; positive on the interior side. */
export function edgeSignedDistance(px: number, py: number, edge: Edge): number;

/** Whether a cell-space point is inside the L, by the winding number. */
export function pointIsInside(px: number, py: number): boolean;

/** Exact signed distance from a cell-space point to the L's boundary. */
export function trueDistance(px: number, py: number): number;

/**
 * One channel's value: the exact signed distance, except in the two
 * contamination zones where a single channel carries a far edge's raw
 * signed distance.
 */
export function channelDistance(
  px: number,
  py: number,
  channel: number,
): number;

/** Outline-edge indices assigned to each MSDF channel in the fixture field. */
export const CHANNEL_EDGE_INDICES: readonly (readonly number[])[];

/**
 * Builds the three-channel fixture field for one glyph cell inside a layout.
 */
export function buildMsdfFixtureField(
  layout: {
    readonly width: number;
    readonly height: number;
    readonly cellWidth: number;
    readonly cellHeight: number;
  },
  cell: { readonly x: number; readonly y: number },
  outside?: number,
): Float32Array;

/** Unsigned distance from a cell-space point to the L's outline. */
export function lBoundaryDistance(px: number, py: number): number;

/** Fraction of an axis-aligned square covered by one rectangle. */
export function rectCoverage(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rect: readonly [number, number, number, number],
): number;

/** Exact coverage fraction of a cell-space square inside the fixture L. */
export function lCoverage(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number;

/** The middle of three values — the min/max median shape the shader compiles. */
export function medianOfThree(a: number, b: number, c: number): number;

/** Distance a decoded atlas texel carries through the median combine. */
export function medianDistance(channels: number[], range: number): number;

/** The same decode through a mean combine — the excluded implementation. */
export function meanDistance(channels: number[], range: number): number;

/** Screen coverage the material reconstructs from a decoded distance. */
export function coverageFromDistance(distance: number): number;
