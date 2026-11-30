import { Vector3, type Matrix4 } from "@fourjs/math";
import { meshExportRanges } from "./mesh-export-ranges.js";
import type { BufferGeometry, GeometryGroup } from "./buffer-geometry.js";

/** A triangle mesh and its optional affine transform into the output coordinate system. */
export interface StlMesh {
  geometry: BufferGeometry;
  /** Selected material groups in submission order, when exporting a multi-material mesh. */
  groups?: readonly GeometryGroup[];
  /** Optional posed vertex positions in the same local frame and index order. */
  positions?: Float32Array;
  transform?: Matrix4;
}

/** Writes one binary STL solid from indexed or unindexed native triangle meshes. */
export function exportBinaryStl(meshes: readonly StlMesh[]): ArrayBuffer {
  let faces = 0;
  for (const { geometry, groups } of meshes) {
    assertTriangles(geometry);
    for (const range of meshExportRanges(geometry, groups))
      faces += range.count / 3;
  }
  if (faces > 0xffffffff)
    throw new RangeError("STL stores at most 2^32 - 1 triangles.");
  const buffer = new ArrayBuffer(84 + faces * 50);
  const data = new DataView(buffer);
  data.setUint32(80, faces, true);
  let offset = 84;
  visitFacets(meshes, (normal, vertices) => {
    for (let field = -1; field < 3; field++) {
      const vector = field < 0 ? normal : vertices[field];
      data.setFloat32(offset, vector.x, true);
      data.setFloat32(offset + 4, vector.y, true);
      data.setFloat32(offset + 8, vector.z, true);
      offset += 12;
    }
    offset += 2; // No per-facet color or other vendor attributes.
  });
  return buffer;
}

/** Visits transformed facets in draw order, computing the geometric normal after transformation. */
function visitFacets(
  meshes: readonly StlMesh[],
  write: (normal: Vector3, vertices: readonly Vector3[]) => void,
): void {
  const vertices = [new Vector3(), new Vector3(), new Vector3()];
  const normal = new Vector3();
  const side = new Vector3();

  for (const {
    geometry,
    groups,
    transform,
    positions = geometry.positions,
  } of meshes) {
    assertTriangles(geometry);
    const { indices } = geometry;
    const mirrored = transform !== undefined && transform.determinant() < 0;
    if (positions.length !== geometry.positions.length)
      throw new RangeError("STL posed positions must match the geometry.");
    for (const { start, count } of meshExportRanges(geometry, groups)) {
      for (let face = start; face < start + count; face += 3) {
        for (let corner = 0; corner < 3; corner++) {
          const local = face + (mirrored && corner > 0 ? 3 - corner : corner);
          const index = 3 * (indices?.[local] ?? local);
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
        write(normal, vertices);
      }
    }
  }
}

/** Writes a named ASCII STL solid from native triangle meshes. */
export function exportAsciiStl(
  meshes: readonly StlMesh[],
  name = "mesh",
): string {
  if (/[^ -~]/u.test(name))
    throw new RangeError(
      "An ASCII STL solid name must contain printable ASCII characters.",
    );
  const lines = [`solid ${name}`];
  visitFacets(meshes, (normal, vertices) => {
    lines.push(
      `  facet normal ${normal.x} ${normal.y} ${normal.z}`,
      "    outer loop",
    );
    for (const vertex of vertices)
      lines.push(`      vertex ${vertex.x} ${vertex.y} ${vertex.z}`);
    lines.push("    endloop", "  endfacet");
  });
  lines.push(`endsolid ${name}`, "");
  return lines.join("\n");
}

/** Checks the primitive topology before encoding facets. */
function assertTriangles(geometry: BufferGeometry): void {
  if (geometry.mode !== "triangles")
    throw new RangeError("STL requires triangle geometry.");
}
