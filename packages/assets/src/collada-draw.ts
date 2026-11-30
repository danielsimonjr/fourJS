/** One draw in authored coordinates with separate attribute indices resolved into corner streams. */
export interface ColladaMeshDraw {
  geometry: string;
  material?: string;
  /** Original position indices for scene deformation. */
  positionIndices?: Uint32Array;
  mode: "triangles" | "lines";
  attributes: Map<string, { width: number; array: Float32Array }>;
}
