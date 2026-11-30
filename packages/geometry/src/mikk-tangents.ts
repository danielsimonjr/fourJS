import type { BufferGeometry } from "./buffer-geometry.js";

/** Tangent-generation entry point of an initialized MikkTSpace implementation. */
export interface MikkTSpaceGenerator {
  generateTangents(
    positions: Float32Array,
    normals: Float32Array,
    uvs: Float32Array,
  ): Float32Array;
}

/**
 * Returns an independently owned, non-indexed mesh with one MikkTSpace frame
 * per triangle corner. The default flips handedness for glTF normal maps.
 * Initialize the supplied generator before calling this function.
 */
export function withMikkTangents(
  source: BufferGeometry,
  generator: MikkTSpaceGenerator,
  flipHandedness = true,
): BufferGeometry {
  if (
    source.disposed ||
    source.mode !== "triangles" ||
    source.drawCount % 3 ||
    !source.normals ||
    !source.uvs
  )
    throw new TypeError(
      "MikkTSpace requires live triangle geometry with normals and UVs.",
    );
  const result = source.indices ? source.toNonIndexed() : source.clone();
  try {
    const tangents = generator
      .generateTangents(result.positions, result.normals!, result.uvs!)
      .slice();
    if (tangents.length !== 4 * result.vertexCount)
      throw new RangeError("Expected one MikkTSpace tangent per corner.");
    if (flipHandedness)
      for (let i = 3; i < tangents.length; i += 4) tangents[i] = -tangents[i];
    result.tangents = tangents;
    return result;
  } catch (error) {
    result.dispose();
    throw error;
  }
}
