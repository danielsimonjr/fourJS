import type { Matrix4 } from "@fourjs/math";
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
  for (let mIdx = 0; mIdx < meshes.length; mIdx++) {
    const { geometry, groups } = meshes[mIdx];
    assertTriangles(geometry);
    const ranges = meshExportRanges(geometry, groups);
    for (let r = 0; r < ranges.length; r++) faces += ranges[r].count / 3;
  }
  if (faces > 0xffffffff)
    throw new RangeError("STL stores at most 2^32 - 1 triangles.");
  const buffer = new ArrayBuffer(84 + faces * 50);
  const data = new DataView(buffer);
  data.setUint32(80, faces, true);
  let offset = 84;

  for (let mIdx = 0; mIdx < meshes.length; mIdx++) {
    const {
      geometry,
      groups,
      transform,
      positions = geometry.positions,
    } = meshes[mIdx];
    assertTriangles(geometry);
    if (positions.length !== geometry.positions.length)
      throw new RangeError("STL posed positions must match the geometry.");
    const indices = geometry.indices;
    const ranges = meshExportRanges(geometry, groups);
    if (transform === undefined) {
      for (let r = 0; r < ranges.length; r++) {
        const { start, count } = ranges[r];
        const end = start + count;
        for (let face = start; face < end; face += 3) {
          const i0 = (indices !== undefined ? indices[face] : face) * 3;
          const i1 = (indices !== undefined ? indices[face + 1] : face + 1) * 3;
          const i2 = (indices !== undefined ? indices[face + 2] : face + 2) * 3;
          const x0 = Math.fround(positions[i0]);
          const y0 = Math.fround(positions[i0 + 1]);
          const z0 = Math.fround(positions[i0 + 2]);
          const x1 = Math.fround(positions[i1]);
          const y1 = Math.fround(positions[i1 + 1]);
          const z1 = Math.fround(positions[i1 + 2]);
          const x2 = Math.fround(positions[i2]);
          const y2 = Math.fround(positions[i2 + 1]);
          const z2 = Math.fround(positions[i2 + 2]);
          if (
            x0 - x0 !== 0 ||
            y0 - y0 !== 0 ||
            z0 - z0 !== 0 ||
            x1 - x1 !== 0 ||
            y1 - y1 !== 0 ||
            z1 - z1 !== 0 ||
            x2 - x2 !== 0 ||
            y2 - y2 !== 0 ||
            z2 - z2 !== 0
          ) {
            throw new RangeError(
              "Transformed STL vertices must fit finite float32 coordinates.",
            );
          }
          const e1x = x1 - x0,
            e1y = y1 - y0,
            e1z = z1 - z0;
          const e2x = x2 - x0,
            e2y = y2 - y0,
            e2z = z2 - z0;
          let nx = e1y * e2z - e1z * e2y;
          let ny = e1z * e2x - e1x * e2z;
          let nz = e1x * e2y - e1y * e2x;
          const lenSq = nx * nx + ny * ny + nz * nz;
          const length =
            lenSq > 1e-300 && lenSq < 1e300
              ? Math.sqrt(lenSq)
              : Math.hypot(nx, ny, nz);
          if (length > 0) {
            const inv = 1 / length;
            nx *= inv;
            ny *= inv;
            nz *= inv;
          }
          data.setFloat32(offset, nx, true);
          data.setFloat32(offset + 4, ny, true);
          data.setFloat32(offset + 8, nz, true);
          data.setFloat32(offset + 12, x0, true);
          data.setFloat32(offset + 16, y0, true);
          data.setFloat32(offset + 20, z0, true);
          data.setFloat32(offset + 24, x1, true);
          data.setFloat32(offset + 28, y1, true);
          data.setFloat32(offset + 32, z1, true);
          data.setFloat32(offset + 36, x2, true);
          data.setFloat32(offset + 40, y2, true);
          data.setFloat32(offset + 44, z2, true);
          offset += 50;
        }
      }
    } else {
      const mirrored = transform.determinant() < 0;
      const e = transform.elements;
      const m0 = e[0],
        m1 = e[1],
        m2 = e[2],
        m3 = e[3];
      const m4 = e[4],
        m5 = e[5],
        m6 = e[6],
        m7 = e[7];
      const m8 = e[8],
        m9 = e[9],
        m10 = e[10],
        m11 = e[11];
      const m12 = e[12],
        m13 = e[13],
        m14 = e[14],
        m15 = e[15];
      const affine = m3 === 0 && m7 === 0 && m11 === 0 && m15 === 1;
      for (let r = 0; r < ranges.length; r++) {
        const { start, count } = ranges[r];
        const end = start + count;
        for (let face = start; face < end; face += 3) {
          const f1 = mirrored ? face + 2 : face + 1;
          const f2 = mirrored ? face + 1 : face + 2;
          const i0 = (indices !== undefined ? indices[face] : face) * 3;
          const i1 = (indices !== undefined ? indices[f1] : f1) * 3;
          const i2 = (indices !== undefined ? indices[f2] : f2) * 3;
          let x0: number, y0: number, z0: number;
          let x1: number, y1: number, z1: number;
          let x2: number, y2: number, z2: number;
          if (affine) {
            const ax = positions[i0],
              ay = positions[i0 + 1],
              az = positions[i0 + 2];
            x0 = Math.fround(m0 * ax + m4 * ay + m8 * az + m12);
            y0 = Math.fround(m1 * ax + m5 * ay + m9 * az + m13);
            z0 = Math.fround(m2 * ax + m6 * ay + m10 * az + m14);
            const bx = positions[i1],
              by = positions[i1 + 1],
              bz = positions[i1 + 2];
            x1 = Math.fround(m0 * bx + m4 * by + m8 * bz + m12);
            y1 = Math.fround(m1 * bx + m5 * by + m9 * bz + m13);
            z1 = Math.fround(m2 * bx + m6 * by + m10 * bz + m14);
            const cx = positions[i2],
              cy = positions[i2 + 1],
              cz = positions[i2 + 2];
            x2 = Math.fround(m0 * cx + m4 * cy + m8 * cz + m12);
            y2 = Math.fround(m1 * cx + m5 * cy + m9 * cz + m13);
            z2 = Math.fround(m2 * cx + m6 * cy + m10 * cz + m14);
          } else {
            const ax = positions[i0],
              ay = positions[i0 + 1],
              az = positions[i0 + 2];
            const w0 = 1 / (m3 * ax + m7 * ay + m11 * az + m15);
            x0 = Math.fround((m0 * ax + m4 * ay + m8 * az + m12) * w0);
            y0 = Math.fround((m1 * ax + m5 * ay + m9 * az + m13) * w0);
            z0 = Math.fround((m2 * ax + m6 * ay + m10 * az + m14) * w0);
            const bx = positions[i1],
              by = positions[i1 + 1],
              bz = positions[i1 + 2];
            const w1 = 1 / (m3 * bx + m7 * by + m11 * bz + m15);
            x1 = Math.fround((m0 * bx + m4 * by + m8 * bz + m12) * w1);
            y1 = Math.fround((m1 * bx + m5 * by + m9 * bz + m13) * w1);
            z1 = Math.fround((m2 * bx + m6 * by + m10 * bz + m14) * w1);
            const cx = positions[i2],
              cy = positions[i2 + 1],
              cz = positions[i2 + 2];
            const w2 = 1 / (m3 * cx + m7 * cy + m11 * cz + m15);
            x2 = Math.fround((m0 * cx + m4 * cy + m8 * cz + m12) * w2);
            y2 = Math.fround((m1 * cx + m5 * cy + m9 * cz + m13) * w2);
            z2 = Math.fround((m2 * cx + m6 * cy + m10 * cz + m14) * w2);
          }
          if (
            x0 - x0 !== 0 ||
            y0 - y0 !== 0 ||
            z0 - z0 !== 0 ||
            x1 - x1 !== 0 ||
            y1 - y1 !== 0 ||
            z1 - z1 !== 0 ||
            x2 - x2 !== 0 ||
            y2 - y2 !== 0 ||
            z2 - z2 !== 0
          ) {
            throw new RangeError(
              "Transformed STL vertices must fit finite float32 coordinates.",
            );
          }
          const e1x = x1 - x0,
            e1y = y1 - y0,
            e1z = z1 - z0;
          const e2x = x2 - x0,
            e2y = y2 - y0,
            e2z = z2 - z0;
          let nx = e1y * e2z - e1z * e2y;
          let ny = e1z * e2x - e1x * e2z;
          let nz = e1x * e2y - e1y * e2x;
          const lenSq = nx * nx + ny * ny + nz * nz;
          const length =
            lenSq > 1e-300 && lenSq < 1e300
              ? Math.sqrt(lenSq)
              : Math.hypot(nx, ny, nz);
          if (length > 0) {
            const inv = 1 / length;
            nx *= inv;
            ny *= inv;
            nz *= inv;
          }
          data.setFloat32(offset, nx, true);
          data.setFloat32(offset + 4, ny, true);
          data.setFloat32(offset + 8, nz, true);
          data.setFloat32(offset + 12, x0, true);
          data.setFloat32(offset + 16, y0, true);
          data.setFloat32(offset + 20, z0, true);
          data.setFloat32(offset + 24, x1, true);
          data.setFloat32(offset + 28, y1, true);
          data.setFloat32(offset + 32, z1, true);
          data.setFloat32(offset + 36, x2, true);
          data.setFloat32(offset + 40, y2, true);
          data.setFloat32(offset + 44, z2, true);
          offset += 50;
        }
      }
    }
  }
  return buffer;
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
  const chunks = [`solid ${name}`];
  for (let mIdx = 0; mIdx < meshes.length; mIdx++) {
    const {
      geometry,
      groups,
      transform,
      positions = geometry.positions,
    } = meshes[mIdx];
    assertTriangles(geometry);
    if (positions.length !== geometry.positions.length)
      throw new RangeError("STL posed positions must match the geometry.");
    const indices = geometry.indices;
    const ranges = meshExportRanges(geometry, groups);
    const mirrored = transform !== undefined && transform.determinant() < 0;
    const e = transform?.elements;
    const m0 = e ? e[0] : 1,
      m1 = e ? e[1] : 0,
      m2 = e ? e[2] : 0,
      m3 = e ? e[3] : 0;
    const m4 = e ? e[4] : 0,
      m5 = e ? e[5] : 1,
      m6 = e ? e[6] : 0,
      m7 = e ? e[7] : 0;
    const m8 = e ? e[8] : 0,
      m9 = e ? e[9] : 0,
      m10 = e ? e[10] : 1,
      m11 = e ? e[11] : 0;
    const m12 = e ? e[12] : 0,
      m13 = e ? e[13] : 0,
      m14 = e ? e[14] : 0,
      m15 = e ? e[15] : 1;
    const affine = m3 === 0 && m7 === 0 && m11 === 0 && m15 === 1;

    for (let r = 0; r < ranges.length; r++) {
      const { start, count } = ranges[r];
      const end = start + count;
      for (let face = start; face < end; face += 3) {
        const f1 = mirrored ? face + 2 : face + 1;
        const f2 = mirrored ? face + 1 : face + 2;
        const i0 = (indices !== undefined ? indices[face] : face) * 3;
        const i1 = (indices !== undefined ? indices[f1] : f1) * 3;
        const i2 = (indices !== undefined ? indices[f2] : f2) * 3;
        let x0: number, y0: number, z0: number;
        let x1: number, y1: number, z1: number;
        let x2: number, y2: number, z2: number;
        if (transform === undefined) {
          x0 = Math.fround(positions[i0]);
          y0 = Math.fround(positions[i0 + 1]);
          z0 = Math.fround(positions[i0 + 2]);
          x1 = Math.fround(positions[i1]);
          y1 = Math.fround(positions[i1 + 1]);
          z1 = Math.fround(positions[i1 + 2]);
          x2 = Math.fround(positions[i2]);
          y2 = Math.fround(positions[i2 + 1]);
          z2 = Math.fround(positions[i2 + 2]);
        } else if (affine) {
          const ax = positions[i0],
            ay = positions[i0 + 1],
            az = positions[i0 + 2];
          x0 = Math.fround(m0 * ax + m4 * ay + m8 * az + m12);
          y0 = Math.fround(m1 * ax + m5 * ay + m9 * az + m13);
          z0 = Math.fround(m2 * ax + m6 * ay + m10 * az + m14);
          const bx = positions[i1],
            by = positions[i1 + 1],
            bz = positions[i1 + 2];
          x1 = Math.fround(m0 * bx + m4 * by + m8 * bz + m12);
          y1 = Math.fround(m1 * bx + m5 * by + m9 * bz + m13);
          z1 = Math.fround(m2 * bx + m6 * by + m10 * bz + m14);
          const cx = positions[i2],
            cy = positions[i2 + 1],
            cz = positions[i2 + 2];
          x2 = Math.fround(m0 * cx + m4 * cy + m8 * cz + m12);
          y2 = Math.fround(m1 * cx + m5 * cy + m9 * cz + m13);
          z2 = Math.fround(m2 * cx + m6 * cy + m10 * cz + m14);
        } else {
          const ax = positions[i0],
            ay = positions[i0 + 1],
            az = positions[i0 + 2];
          const w0 = 1 / (m3 * ax + m7 * ay + m11 * az + m15);
          x0 = Math.fround((m0 * ax + m4 * ay + m8 * az + m12) * w0);
          y0 = Math.fround((m1 * ax + m5 * ay + m9 * az + m13) * w0);
          z0 = Math.fround((m2 * ax + m6 * ay + m10 * az + m14) * w0);
          const bx = positions[i1],
            by = positions[i1 + 1],
            bz = positions[i1 + 2];
          const w1 = 1 / (m3 * bx + m7 * by + m11 * bz + m15);
          x1 = Math.fround((m0 * bx + m4 * by + m8 * bz + m12) * w1);
          y1 = Math.fround((m1 * bx + m5 * by + m9 * bz + m13) * w1);
          z1 = Math.fround((m2 * bx + m6 * by + m10 * bz + m14) * w1);
          const cx = positions[i2],
            cy = positions[i2 + 1],
            cz = positions[i2 + 2];
          const w2 = 1 / (m3 * cx + m7 * cy + m11 * cz + m15);
          x2 = Math.fround((m0 * cx + m4 * cy + m8 * cz + m12) * w2);
          y2 = Math.fround((m1 * cx + m5 * cy + m9 * cz + m13) * w2);
          z2 = Math.fround((m2 * cx + m6 * cy + m10 * cz + m14) * w2);
        }
        if (
          x0 - x0 !== 0 ||
          y0 - y0 !== 0 ||
          z0 - z0 !== 0 ||
          x1 - x1 !== 0 ||
          y1 - y1 !== 0 ||
          z1 - z1 !== 0 ||
          x2 - x2 !== 0 ||
          y2 - y2 !== 0 ||
          z2 - z2 !== 0
        ) {
          throw new RangeError(
            "Transformed STL vertices must fit finite float32 coordinates.",
          );
        }
        const e1x = x1 - x0,
          e1y = y1 - y0,
          e1z = z1 - z0;
        const e2x = x2 - x0,
          e2y = y2 - y0,
          e2z = z2 - z0;
        let nx = e1y * e2z - e1z * e2y;
        let ny = e1z * e2x - e1x * e2z;
        let nz = e1x * e2y - e1y * e2x;
        const length = Math.hypot(nx, ny, nz);
        if (length > 0) {
          const inv = 1 / length;
          nx *= inv;
          ny *= inv;
          nz *= inv;
        }
        chunks.push(
          `  facet normal ${nx} ${ny} ${nz}`,
          "    outer loop",
          `      vertex ${x0} ${y0} ${z0}`,
          `      vertex ${x1} ${y1} ${z1}`,
          `      vertex ${x2} ${y2} ${z2}`,
          "    endloop",
          "  endfacet",
        );
      }
    }
  }
  chunks.push(`endsolid ${name}`, "");
  return chunks.join("\n");
}

/** Checks the primitive topology before encoding facets. */
function assertTriangles(geometry: BufferGeometry): void {
  if (geometry.mode !== "triangles")
    throw new RangeError("STL requires triangle geometry.");
}
