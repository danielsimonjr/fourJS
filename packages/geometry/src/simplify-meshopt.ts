import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { weldGeometryStreams } from "./merge-vertices.js";
import { compactIndices, simplifyIndices } from "./meshopt-simplifier.js";

/** Simplify by r187's vertex-removal budget with meshoptimizer's normal/UV-weighted edge collapse and compact index order. */
export async function simplifyGeometryByVertexCount(
  source: BufferGeometry,
  removeCount: number,
): Promise<BufferGeometry> {
  if (!Number.isFinite(removeCount))
    throw RangeError("Vertex removal count must be finite.");
  if (source.mode !== "triangles" || source.disposed)
    throw Error("Simplification requires a live triangle mesh.");
  // The caller may still dispose the source in the current task.
  await Promise.resolve();
  if (source.disposed)
    throw Error("The source was disposed before simplification.");
  const welded = source.indices
      ? undefined
      : weldGeometryStreams(source, 1e-4, true, true),
    mesh = welded ?? source;
  try {
    const indices = mesh.indices!,
      count = mesh.vertexCount;
    if (!indices.length)
      return copyGeometryStreams(mesh, new Uint32Array(), indices.slice());
    const ratio = Math.min(1, Math.max(0, 1 - removeCount / count));
    const limit = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
    const { normals, uvs } = mesh,
      weights: number[] = [];
    if (normals) weights.push(0.25, 0.25, 0.25);
    if (uvs) weights.push(0.5, 0.5);
    const attributes = new Float32Array(count * weights.length);
    for (let i = 0, offset = 0; i < count; i++) {
      if (normals)
        for (let c = 0; c < 3; c++) attributes[offset++] = normals[i * 3 + c];
      if (uvs)
        for (let c = 0; c < 2; c++) attributes[offset++] = uvs[i * 2 + c];
    }
    const reduced = simplifyIndices(
        indices,
        mesh.positions,
        attributes,
        weights,
        limit,
        1,
      ),
      order = compactIndices(reduced, count);
    return copyGeometryStreams(
      mesh,
      order,
      indices instanceof Uint16Array ? Uint16Array.from(reduced) : reduced,
    );
  } finally {
    welded?.dispose();
  }
}
