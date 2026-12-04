/** Endcap style shared by screen-space and world-space wide-line builders. */
export type WideLineCap = "round" | "butt";

/** Segments on a full projected cap ring (each end uses half of these). */
export const WIDE_LINE_ROUND_CAP_SEGMENTS = 32;

/**
 * Solid polylines default to round ends. Dashed / path-distance / independent
 * pair strokes stay square: r187 `Line2NodeMaterial` discards the cap region
 * (`vUv.y < -1 || vUv.y > 1`) whenever `useDash` is set, so dash cuts and
 * dashed polyline ends are butt, not half-discs.
 */
export function defaultWideLineCap(
  dashOrOptions?:
    | boolean
    | {
        readonly segments?: boolean;
        readonly pathUvs?: boolean;
        readonly dash?: boolean;
      },
): WideLineCap {
  if (typeof dashOrOptions === "boolean")
    return dashOrOptions ? "butt" : "round";
  const o = dashOrOptions ?? {};
  return o.segments || o.pathUvs || o.dash ? "butt" : "round";
}

/**
 * Triangulate a triangle fan from vertex `center` through arc vertices
 * `[center + 1, …, center + arcCount]` with the mesh's clip-space winding.
 */
export function appendCapFanIndices(
  indices: number[],
  center: number,
  arcCount: number,
  negativeDeterminant: boolean,
): void {
  for (let i = 0; i < arcCount; i++)
    if (negativeDeterminant)
      indices.push(center, center + i + 2, center + i + 1);
    else indices.push(center, center + i + 1, center + i + 2);
}
