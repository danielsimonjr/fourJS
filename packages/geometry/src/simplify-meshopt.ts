import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { weldGeometryStreams } from "./merge-vertices.js";

/** Simplify by r187's vertex-removal budget using meshoptimizer's normal/UV-weighted collapse and compact index order. */
export async function simplifyGeometryByVertexCount(
  source: BufferGeometry,
  removeCount: number,
): Promise<BufferGeometry> {
  if (!Number.isFinite(removeCount))
    throw RangeError("Vertex removal count must be finite.");
  if (source.mode !== "triangles" || source.disposed)
    throw Error("Simplification requires a live triangle mesh.");
  const { MeshoptSimplifier } = await import("meshoptimizer/simplifier");
  await MeshoptSimplifier.ready;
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
    const original = Uint32Array.from(indices),
      weights: number[] = [];
    if (mesh.normals) weights.push(0.25, 0.25, 0.25);
    if (mesh.uvs) weights.push(0.5, 0.5);
    let reduced: Uint32Array;
    if (weights.length) {
      const { normals, uvs } = mesh;
      const attributes = new Float32Array(count * weights.length);
      for (let i = 0; i < count; i++) {
        let offset = i * weights.length;
        if (normals)
          for (let c = 0; c < 3; c++) attributes[offset++] = normals[i * 3 + c];
        if (uvs)
          for (let c = 0; c < 2; c++) attributes[offset++] = uvs[i * 2 + c];
      }
      [reduced] = MeshoptSimplifier.simplifyWithAttributes(
        original,
        mesh.positions,
        3,
        attributes,
        weights.length,
        weights,
        null,
        limit,
        1,
      );
    } else
      [reduced] = MeshoptSimplifier.simplify(
        original,
        mesh.positions,
        3,
        limit,
        1,
      );
    const [remap, unique] = MeshoptSimplifier.compactMesh(reduced),
      order = new Uint32Array(unique);
    for (let i = 0; i < remap.length; i++)
      if (remap[i] !== 0xffffffff) order[remap[i]] = i;
    return copyGeometryStreams(
      mesh,
      order,
      indices instanceof Uint16Array ? Uint16Array.from(reduced) : reduced,
    );
  } finally {
    welded?.dispose();
  }
}
