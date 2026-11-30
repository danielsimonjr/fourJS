import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { mergeVertices } from "./merge-vertices.js";
import { clusterMeshletIndices, type MeshletSet } from "./meshlets.js";
import { createIndices } from "./primitive-support.js";
import { reduceMeshIndices } from "./simplify.js";

/** One spatially clustered triangle LOD. Error bounds source-vertex displacement in local units. */
export interface MeshletLevel extends MeshletSet {
  readonly error: number;
}

/** Welded authored attributes shared by every index level; dispose geometry when finished. */
export interface MeshletLODs {
  readonly geometry: BufferGeometry;
  readonly levels: readonly MeshletLevel[];
}

/** Builds a shared-vertex LOD chain with meshlet bounds and accumulated geometric error. */
export function buildMeshletLODs(
  source: BufferGeometry,
  options: {
    ratios?: readonly number[];
    maxTriangles?: number;
    firstTriangle?: number;
    triangleCount?: number;
  } = {},
): MeshletLODs {
  const ratios = options.ratios ?? [1, 0.55, 0.25, 0.1, 0.04, 0.015],
    limit = options.maxTriangles ?? 64,
    total = source.drawCount / 3,
    first = options.firstTriangle ?? 0,
    count = options.triangleCount ?? total - first;
  if (
    source.disposed ||
    source.mode !== "triangles" ||
    ![first, count, limit].every(Number.isSafeInteger) ||
    first < 0 ||
    count < 0 ||
    first + count > total ||
    limit < 1 ||
    ratios[0] !== 1 ||
    ratios.some(
      (r, i) => !Number.isFinite(r) || r <= 0 || (i > 0 && r >= ratios[i - 1]),
    )
  )
    throw new RangeError(
      "Invalid meshlet source, range, capacity or decreasing LOD ratios.",
    );
  let input = source;
  if (first !== 0 || count !== total) {
    const order = Uint32Array.from(
      { length: count * 3 },
      (_, i) => source.indices?.[first * 3 + i] ?? first * 3 + i,
    );
    input = copyGeometryStreams(source, order);
  }
  let geometry: BufferGeometry;
  try {
    geometry = mergeVertices(input, 0);
  } finally {
    if (input !== source) input.dispose();
  }
  try {
    let indices = geometry.indices!;
    let origins = Uint32Array.from({ length: count }, (_, i) => first + i);
    const radii = new Float64Array(geometry.vertexCount);
    const levels: MeshletLevel[] = [];
    let error = 0;
    for (const ratio of ratios) {
      if (ratio !== 1) {
        const target = Math.max(1, Math.floor(count * ratio));
        if (indices.length <= target * 3) continue;
        const kept: number[] = [];
        const reduced = reduceMeshIndices(
          geometry,
          indices,
          target,
          radii,
          kept,
        );
        if (reduced.length === 0 || reduced.length >= indices.length) continue;
        origins = Uint32Array.from(kept, (i) => origins[i]);
        indices = createIndices(reduced.length, geometry.vertexCount);
        indices.set(reduced);
        for (const r of radii) error = Math.max(error, r);
      }
      const set = clusterMeshletIndices(
        geometry,
        indices,
        0,
        indices.length / 3,
        limit,
      );
      for (let i = 0; i < set.sourceTriangles.length; i++)
        set.sourceTriangles[i] = origins[set.sourceTriangles[i]];
      levels.push({ ...set, error });
    }
    return { geometry, levels };
  } catch (e) {
    geometry.dispose();
    throw e;
  }
}
