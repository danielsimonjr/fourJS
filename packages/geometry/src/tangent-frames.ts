import type { BufferGeometry } from "./buffer-geometry.js";

/**
 * Builds a packed XYZW tangent stream for an indexed or unindexed triangle mesh.
 * XYZ is the unit tangent orthogonal to the authored normal. W orients the
 * bitangent as W * cross(normal, tangent). Split vertices at mirrored UV seams.
 * Authored groups select contributing triangles independently of the draw range.
 * Referenced vertices without a UV gradient receive a zero tangent and positive handedness.
 * Unreferenced vertices keep their authored tangents or zero when no stream exists.
 */
export function computeTangents(source: BufferGeometry): Float32Array {
  const { positions, indices, normals, uvs } = source;
  if (source.disposed || source.mode !== "triangles" || !normals || !uvs)
    throw new TypeError(
      "Tangents require live triangle geometry with normals and UVs.",
    );
  const tangents = new Float64Array(positions.length);
  const bitangents = new Float64Array(positions.length);
  const used = new Uint8Array(source.vertexCount);
  const groups = source.groups.length
    ? source.groups
    : [{ start: 0, count: source.drawCount }];
  for (const { start, count } of groups) {
    if (
      !Number.isSafeInteger(start) ||
      !(Number.isSafeInteger(count) || count === Infinity)
    )
      throw new RangeError(
        "Tangent groups require integral element offsets and counts.",
      );
    const end = Math.min(source.drawCount, start + count);
    for (let i = Math.max(0, start); i + 2 < end; i += 3) {
      const a = indices?.[i] ?? i;
      const b = indices?.[i + 1] ?? i + 1;
      const c = indices?.[i + 2] ?? i + 2;
      used[a] = used[b] = used[c] = 1;
      const du1 = uvs[2 * b] - uvs[2 * a];
      const dv1 = uvs[2 * b + 1] - uvs[2 * a + 1];
      const du2 = uvs[2 * c] - uvs[2 * a];
      const dv2 = uvs[2 * c + 1] - uvs[2 * a + 1];
      const determinant = du1 * dv2 - du2 * dv1;
      if (determinant === 0) continue;
      for (let axis = 0; axis < 3; axis++) {
        const ab = positions[3 * b + axis] - positions[3 * a + axis];
        const ac = positions[3 * c + axis] - positions[3 * a + axis];
        const tangent = (dv2 * ab - dv1 * ac) / determinant;
        const bitangent = (du1 * ac - du2 * ab) / determinant;
        for (let corner = i; corner < i + 3; corner++) {
          const offset = 3 * (indices?.[corner] ?? corner) + axis;
          tangents[offset] += tangent;
          bitangents[offset] += bitangent;
        }
      }
    }
  }
  const output =
    source.tangents?.slice() ?? new Float32Array(source.vertexCount * 4);
  for (let vertex = 0; vertex < source.vertexCount; vertex++) {
    if (!used[vertex]) continue;
    const i = vertex * 3;
    const nx = normals[i],
      ny = normals[i + 1],
      nz = normals[i + 2];
    const tx = tangents[i],
      ty = tangents[i + 1],
      tz = tangents[i + 2];
    const normalSquared = nx * nx + ny * ny + nz * nz;
    const projection = normalSquared
      ? (tx * nx + ty * ny + tz * nz) / normalSquared
      : 0;
    const x = tx - projection * nx,
      y = ty - projection * ny,
      z = tz - projection * nz;
    const length = Math.hypot(x, y, z) || 1;
    const offset = vertex * 4;
    output[offset] = x / length;
    output[offset + 1] = y / length;
    output[offset + 2] = z / length;
    const orientation =
      (ny * tz - nz * ty) * bitangents[i] +
      (nz * tx - nx * tz) * bitangents[i + 1] +
      (nx * ty - ny * tx) * bitangents[i + 2];
    output[offset + 3] = orientation < 0 ? -1 : 1;
  }
  return output;
}
