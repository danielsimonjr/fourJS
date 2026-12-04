/** The independent CPU oracle `node-points-sprite-check.ts` compares against. */

/** Render target size in physical pixels, shared by both engines. */
export const WIDTH: number;
/** Render target size in physical pixels, shared by both engines. */
export const HEIGHT: number;
/** World units mapped to one pixel; the ortho view is 4×2 world units. */
export const UNIT: number;
/** Orthographic view half-extents in world units. */
export const HALF_WIDTH: number;
/** Orthographic view half-extents in world units. */
export const HALF_HEIGHT: number;
/** The known background both engines clear to, straight alpha. */
export const BACKGROUND: readonly number[];
/** Base point-sprite size in physical pixels (r187 `sizeNode` = 8). */
export const POINT_PIXEL_SIZE: number;
/** The `colorNode` override value, in the target's linear space. */
export const OVERRIDE_COLOR: readonly number[];
/** The `opacityNode` override value. */
export const OVERRIDE_OPACITY: number;
/** The `positionNode` offset: 0.25 world units along X. */
export const POSITION_OFFSET: readonly number[];
/** The `material.color` control value — red, with no `colorNode` set. */
export const MATERIAL_COLOR: readonly number[];
/** Per-point world-space centers, xyz triplets. */
export const POINT_CENTERS: readonly number[];
/** Per-sprite world-space centers, xyz triplets. */
export const SPRITE_CENTERS: readonly number[];

/** One comparison row's authored overrides, shared by both engines. */
export interface PointsSpriteRow {
  readonly family: "points" | "sprites";
  readonly kind: string;
  /** Applies the `positionNode` offset when true. */
  readonly offset?: boolean;
  /** The `scaleNode` multiplier, when the row sets the override. */
  readonly scale?: number;
  /** Sets `colorNode` to the comparison colour when true. */
  readonly color?: boolean;
  /** Sets `opacityNode` to the comparison opacity when true. */
  readonly opacity?: boolean;
  /** Sets r187's plain `material.color` (no `colorNode`) when true. */
  readonly materialColor?: boolean;
}

/** The comparison rows, in probe order. */
export const ROWS: readonly PointsSpriteRow[];

/** The row's per-point world centers, with the `positionNode` offset applied. */
export function rowCenters(row: PointsSpriteRow): number[][];
/** The row's covered-quad half extent in pixels. */
export function rowHalfExtent(row: PointsSpriteRow): number;
/** The row's covered-texel RGB: the override result over the background. */
export function rowColor(row: PointsSpriteRow): number[];
/** Expected RGBA of one texel as target-space floats. */
export function expectedTexel(
  row: PointsSpriteRow,
  bx: number,
  by: number,
): number[];
