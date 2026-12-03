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

/** Each engine's `viewport`, in that engine's own y convention. */
export function expectedViewport(
  pass: AsymmetricPass,
  engine: "native" | "reference",
): number[];

/** Expected `viewportUV` for one texel, against the engine's own `viewport`. */
export function expectedViewportUv(
  op: string,
  pass: AsymmetricPass,
  bx: number,
  by: number,
  engine: "native" | "reference",
): number[] | null;
