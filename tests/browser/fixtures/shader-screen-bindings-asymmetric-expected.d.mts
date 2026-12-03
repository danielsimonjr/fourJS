/** The independent CPU oracle the asymmetric-rect screen checks compare against. */

/** One pass geometry: destination size, pixel ratio and viewport rectangle. */
export interface AsymmetricPass {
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

/** The r187 render-target viewport y that places the same rectangle a fourJS effect rect places. */
export function referenceViewportY(
  rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  h: number,
): number;

/** Whether a readback texel (row 0 = bottom) lies inside the rectangle. */
export function insideRect(
  rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  bx: number,
  by: number,
): boolean;

/** Expected RGBA for one texel of a screen row, or null outside the drawn rect. */
export function expectedAsymmetricRow(
  op: string,
  pass: AsymmetricPass,
  bx: number,
  by: number,
): number[] | null;

/** `viewport` on both engines (r187 top-origin y). */
export function expectedViewport(pass: AsymmetricPass): number[];

/** Expected `viewportUV` for one texel. */
export function expectedViewportUv(
  op: string,
  pass: AsymmetricPass,
  bx: number,
  by: number,
): number[] | null;
