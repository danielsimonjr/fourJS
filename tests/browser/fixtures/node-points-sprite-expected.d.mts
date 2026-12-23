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
/** Centers for the object-transform rows. */
export const OBJECT_POINT_CENTERS: readonly number[];
/** Centers for the object-transform rows. */
export const OBJECT_SPRITE_CENTERS: readonly number[];
/** The object-transform rows' `Object3D.position.x`. */
export const OBJECT_OFFSET_X: number;
/** The object-transform rows' `Object3D.scale` on X and Y. */
export const OBJECT_SCALE: number;

/** One comparison row's authored overrides, shared by both engines. */
export interface PointsSpriteRow {
  readonly family: "points" | "sprites";
  readonly kind: string;
  /** Applies the `positionNode` offset when true. */
  readonly offset?: boolean;
  /** The `scaleNode` multiplier, when the row sets the override. */
  readonly scale?: number;
  /** Turns the sprite by `rotationNode` when true. */
  readonly rotation?: boolean;
  /** Sets `colorNode` to the comparison colour when true. */
  readonly color?: boolean;
  /** Sets `opacityNode` to the comparison opacity when true. */
  readonly opacity?: boolean;
  /** Sets r187's plain `material.color` (no `colorNode`) when true. */
  readonly materialColor?: boolean;
  /** Translates the node by `OBJECT_OFFSET_X` through `Object3D.position`. */
  readonly objectOffset?: boolean;
  /** Scales the node by `OBJECT_SCALE` through `Object3D.scale`. */
  readonly objectScale?: number;
  /** Uses the object-transform rows' near-origin centers. */
  readonly objectTransform?: boolean;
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
