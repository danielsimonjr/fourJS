/** Red pixel counts from r187 WebGL and the selected native renderer for each topology. */
export function probeGltfBasicPrimitives(backend: string): Promise<number[][]>;

/** Compares two folded-face samples with and without authored normals. */
export function probeGltfMissingNormals(backend: string): Promise<number[][]>;
