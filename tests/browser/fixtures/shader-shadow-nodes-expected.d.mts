/** The independent CPU oracle `shader-shadow-nodes-check.ts` compares against. */

/** The one-row target's width; every sampled pixel sits on the quad's center height. */
export const TARGET_SIZE: number;
/** The shared directional light and its shadow camera. */
export const DIRECTIONAL: {
  position: readonly number[];
  near: number;
  far: number;
  extent: number;
  mapSize: number;
  bias: number;
};
/** The directional blocker half-plane. */
export const BLOCKER: { minX: number; maxX: number; distance: number };
/** The point light, its shadow camera and map. */
export const POINT: {
  position: readonly number[];
  near: number;
  far: number;
  bias: number;
  mapSize: number;
};
/** The point blocker box. */
export const BOX: { min: readonly number[]; max: readonly number[] };
/** The transition half-band excluded from the engine-equality asserts. */
export const EDGE_MARGIN: number;
/** One directional row's compare result at a pixel center. */
export function expectedDirectionalPixel(pixelX: number, row: RowShape): 0 | 1;
/** One point row's compare result at a pixel center. */
export function expectedPointPixel(pixelX: number, row: RowShape): 0 | 1;
/** The world-x positions where a row's CPU mask can transition. */
export function rowMaskEdges(row: RowShape): number[];

interface RowShape {
  kind: string;
  light?: readonly number[];
  displaced?: number;
  extent?: number;
}
