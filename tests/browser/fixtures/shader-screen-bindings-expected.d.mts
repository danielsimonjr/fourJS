/** The independent CPU oracle `shader-screen-bindings-check.ts` compares against. */

/** One pass geometry: destination size, pixel ratio and viewport rectangle. */
export interface ScreenPass {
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

/** Expected RGBA for one texel of a screen-metric row, or null outside the drawn rect. */
export function expectedScreenRow(
  op: string,
  pass: ScreenPass,
  bx: number,
  by: number,
): number[] | null;
/** Expected RGBA for a facing row: 1 on the front face, 0 on the back face. */
export function expectedFacing(front: boolean): number[];
