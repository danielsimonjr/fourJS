import { Vector3, type Matrix4 } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";

/** A triangle mesh and its optional affine transform into the output coordinate system. */
export interface StlMesh {
  geometry: BufferGeometry;
  transform?: Matrix4;
}

/** Writes one binary STL solid from indexed or unindexed native triangle meshes. */
export function exportBinaryStl(meshes: readonly StlMesh[]): ArrayBuffer {
  let faces = 0;
  for (const { geometry } of meshes) {
    if (geometry.mode !== "triangles")
      throw new RangeError("STL requires triangle geometry.");
    faces += geometry.drawCount / 3;
  }
  if (faces > 0xffffffff)
    throw new RangeError("STL stores at most 2^32 - 1 triangles.");
  const buffer = new ArrayBuffer(84 + faces * 50);
  const data = new DataView(buffer);
  data.setUint32(80, faces, true);
  let offset = 84;
  const vertices = [new Vector3(), new Vector3(), new Vector3()];
  const normal = new Vector3();
  const side = new Vector3();

  for (const { geometry, transform } of meshes) {
    const { indices, positions, drawCount } = geometry;
    for (let face = 0; face < drawCount; face += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const index = 3 * (indices?.[face + corner] ?? face + corner);
        const vertex = vertices[corner];
        vertex.set(
          positions[index],
          positions[index + 1],
          positions[index + 2],
        );
        if (transform !== undefined) vertex.applyMatrix4(transform);
        vertex.set(
          Math.fround(vertex.x),
          Math.fround(vertex.y),
          Math.fround(vertex.z),
        );
        if (
          !Number.isFinite(vertex.x) ||
          !Number.isFinite(vertex.y) ||
          !Number.isFinite(vertex.z)
        ) {
          throw new RangeError(
            "Transformed STL vertices must fit finite float32 coordinates.",
          );
        }
      }
      normal
        .copy(vertices[1])
        .sub(vertices[0])
        .cross(side.copy(vertices[2]).sub(vertices[0]));
      const length = Math.hypot(normal.x, normal.y, normal.z);
      if (length > 0) normal.scale(1 / length);
      for (let field = -1; field < 3; field++) {
        const vector = field < 0 ? normal : vertices[field];
        data.setFloat32(offset, vector.x, true);
        data.setFloat32(offset + 4, vector.y, true);
        data.setFloat32(offset + 8, vector.z, true);
        offset += 12;
      }
      offset += 2; // No per-facet color or other vendor attributes.
    }
  }
  return buffer;
}
