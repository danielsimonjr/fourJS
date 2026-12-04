/** The independent CPU oracle `node-wide-line-check.ts` compares against. */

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
/** The segment's world X extent (plan geometry). */
export const SEGMENT_START_X: number;
/** The segment's world X extent (plan geometry). */
export const SEGMENT_END_X: number;
/** The segment's world Y, off the frame's vertical middle. */
export const SEGMENT_Y: number;
/** The camera's world Z. */
export const CAMERA_Z: number;
/** Line width in physical pixels. */
export const LINE_PIXEL_WIDTH: number;
/** Continuous pixel X of the segment's start, measured from the left edge. */
export const START_PX: number;
/** Continuous pixel X of the segment's end, measured from the left edge. */
export const END_PX: number;
/** Continuous pixel row of the segment's center, measured bottom-first. */
export const CENTER_ROW: number;
/** Half the line width in pixels. */
export const BAND_HALF: number;
/** The `colorNode` override value, in the target's linear space. */
export const OVERRIDE_COLOR: readonly number[];
/** The `opacityNode` override value. */
export const OVERRIDE_OPACITY: number;
/** The `material.color` control value — red, with no `colorNode` set. */
export const MATERIAL_COLOR: readonly number[];

/** One comparison row's authored overrides, shared by both engines. */
export interface WideLineRow {
  readonly kind: string;
  /** Sets `colorNode` to the comparison colour when true. */
  readonly color?: boolean;
  /** Sets r187 `opacityNode` when true. */
  readonly shaderOpacity?: boolean;
  /** Sets fourJS `Material.opacity` when true. */
  readonly materialOpacity?: boolean;
  /** Graph alpha (fourJS `vec4` w, r187 `colorNode` as `vec4`). */
  readonly graphAlpha?: number;
  /** Sets r187's plain `material.color` (no `colorNode`) when true. */
  readonly materialColor?: boolean;
}

/** The comparison rows, in probe order. */
export const ROWS: readonly WideLineRow[];

/** The row's raw fragment RGBA: the override, the control colour, or white. */
export function rowColor(row: WideLineRow): number[];
/** Whether the rectangular band covers a pixel center. */
export function bandCovered(
  px: number,
  py: number,
  pixelWidth?: number,
): boolean;
/** Whether r187's stadium (band plus circular caps) covers a pixel center. */
export function referenceCovered(px: number, py: number): boolean;
/** The texels the endcaps draw beyond the rectangular band, `[bx, by]`. */
export function capTexels(): readonly (readonly [number, number])[];
/** Expected RGBA of one texel as target-space floats. */
export function expectedTexel(
  row: WideLineRow,
  bx: number,
  by: number,
): number[];
