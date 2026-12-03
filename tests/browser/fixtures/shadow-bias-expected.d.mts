/** The independent CPU oracle `shadow-bias-check.ts` compares against. */

/** The one-row target's width; every sampled pixel sits on the quad's center height. */
export const TARGET_SIZE: number;
/** The receiver plane's z (the quad the probes shade). */
export const RECEIVER_Z: number;
/** The transition half-band excluded from the engine-equality asserts. */
export const EDGE_MARGIN: number;
/** The tilted wall blocker the probes cast through. */
export const PLANE: {
  z0: number;
  slope: number;
  minX: number;
  maxX: number;
  height: number;
};
/** The caster mesh's Y rotation and size that realize {@link PLANE}. */
export const PLANE_MESH: {
  rotationY: number;
  centerX: number;
  centerZ: number;
  width: number;
};
/** The directional light, its shadow camera, and the designed biases. */
export const DIRECTIONAL: {
  position: readonly number[];
  extent: number;
  mapSize: number;
  near: number;
  far: number;
  bias: number;
  normalBias: number;
};
/** The spot light, its shadow camera, and the designed biases. */
export const SPOT: {
  position: readonly number[];
  angle: number;
  mapSize: number;
  near: number;
  far: number;
  bias: number;
  normalBias: number;
};
/** The point light, its shadow camera, and the designed biases. */
export const POINT: {
  position: readonly number[];
  normalLight: readonly number[];
  movedLight: readonly number[];
  mapSize: number;
  near: number;
  far: number;
  biasNegative: number;
  biasPositive: number;
  normalBias: number;
};
/** The directional rows the single-map probe renders. */
export const DIRECTIONAL_ROWS: BiasRow[];
/** The directional rows the atlas probe renders (the cascade tile branch). */
export const ATLAS_DIRECTIONAL_ROWS: BiasRow[];
/** The spot rows the atlas probe renders. */
export const SPOT_ROWS: BiasRow[];
/** The point rows the point probe renders. */
export const POINT_ROWS: BiasRow[];

export interface BiasRow {
  name: string;
  kind: "directional" | "spot" | "point";
  bias: number;
  normalBias: number;
  reversed?: boolean;
  light?: readonly number[];
}

/** A row's CPU mask at every target pixel (1 = lit, 0 = shadowed). */
export function expectedRow(kind: BiasRow["kind"], row: BiasRow): number[];
/** The old scaled reading's mask for the same row. */
export function scaledRow(kind: BiasRow["kind"], row: BiasRow): number[];
/** The world-x positions where a row's CPU mask can transition. */
export function rowMaskEdges(kind: BiasRow["kind"], row: BiasRow): number[];
