import {
  buildMeshletLODs,
  buildMeshlets,
  type MeshletLevel,
  type MeshletRange,
  type MeshletSet,
} from "@fourjs/geometry";
import type { BufferGeometry } from "../../geometry.js";

/** Maximum number of LOD levels produced by {@link createMeshlets}. */
export const MAX_LODS = 6;

/** Default triangle capacity per meshlet cluster. */
export const MESHLET_SIZE = 64;

/** Resolves immediately because native fourJS meshlet clustering needs no external WASM fetch. */
export const ready: Promise<void> = Promise.resolve();

/** Options for {@link createMeshlets}. */
export interface CreateMeshletsOptions {
  readonly maxTriangles?: number;
  readonly lods?: boolean;
  readonly ratios?: readonly number[];
}

/** Result of {@link createMeshlets}, combining base meshlet clusters with optional LOD levels. */
export interface MeshletResult extends MeshletSet {
  readonly levels?: readonly MeshletLevel[];
}

/** Partitions a compatibility {@link BufferGeometry} into spatially clustered meshlets via native `@fourjs/geometry`. */
export function createMeshlets(
  geometry: BufferGeometry,
  options: CreateMeshletsOptions = {},
): MeshletResult {
  const maxTriangles = options.maxTriangles ?? MESHLET_SIZE;
  const nativeGeometry = geometry.native;
  if (options.lods) {
    const lods = buildMeshletLODs(nativeGeometry, {
      maxTriangles,
      ratios: options.ratios,
    });
    const base = lods.levels[0];
    return {
      indices: base.indices,
      sourceTriangles: base.sourceTriangles,
      clusters: base.clusters as readonly MeshletRange[],
      levels: lods.levels,
    };
  }
  return buildMeshlets(nativeGeometry, { maxTriangles });
}
