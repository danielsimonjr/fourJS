/** The independent CPU oracle `shader-render-output-dpr-check.ts` compares against. */

/** The clear colour both renderers are given; no graded row may equal it. */
export const RENDER_OUTPUT_CLEAR: readonly number[];

/** Swatch A (left of the rectangle) and B (right), in linear HDR. */
export const RENDER_OUTPUT_SWATCHES: ReadonlyArray<readonly number[]>;

/** One pass geometry: destination size, pixel ratio and viewport rectangle. */
export interface RenderOutputPass {
  readonly dpr: number;
  readonly w: number;
  readonly h: number;
  readonly rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** r187's Reinhard curve at exposure 1, clamped to [0, 1]. */
export function toneMapReinhard(value: number): number;

/** r187's linear-to-sRGB output transfer. */
export function linearToSrgb(value: number): number;

/** One premultiplied RGBA input through the output transform. */
export function expectedRenderOutput(
  rgba: readonly number[],
  toneMapped?: boolean,
  premultiplied?: boolean,
): number[];

/** Which swatch a texel shows: 0, 1, or -1 outside the rectangle or on the split. */
export function swatchIndex(
  pass: RenderOutputPass,
  bx: number,
  by: number,
): number;

/** Expected RGBA for one texel, or null outside the drawn rectangle. */
export function expectedRenderOutputRow(
  pass: RenderOutputPass,
  bx: number,
  by: number,
  toneMapped?: boolean,
): number[] | null;
