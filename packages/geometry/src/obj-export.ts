import { Matrix3, type Matrix4 } from "@fourjs/math";
import { meshExportRanges } from "./mesh-export-ranges.js";
import type { BufferGeometry } from "./buffer-geometry.js";

/** A native geometry with its OBJ object name, group memberships and affine placement. */
export interface ObjMesh {
  readonly geometry: BufferGeometry;
  readonly objectName?: string;
  readonly groups?: readonly string[];
  /** A scalar material uses the draw range; an array names the material slots of submitted geometry groups. */
  readonly material?: string | readonly (string | undefined)[];
  readonly transform?: Matrix4;
}

/** Validates text placed on one OBJ record without quoting or continuation. */
function objLabel(value: string, singleToken = false): string {
  if (
    value.trim() !== value ||
    value.includes("\0") ||
    /[#\\\r\n]/.test(value) ||
    (singleToken && (!value || /\s/.test(value)))
  ) {
    throw new RangeError(
      "Invalid OBJ object, group, material or library name.",
    );
  }
  return value;
}

/** Encodes a linear unit-range vertex color channel for OBJ's sRGB color extension. */
function objColorValue(value: number): number {
  if (value < 0 || value > 1)
    throw new RangeError("OBJ vertex colors must be in the unit range.");
  const srgb =
    value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  const rounded = Math.fround(srgb);
  if (rounded - rounded !== 0)
    throw new RangeError("OBJ attributes must fit finite float32 values.");
  return rounded;
}

/**
 * Writes Wavefront OBJ text for indexed or unindexed triangle, line and point meshes.
 * Vertex references are global across meshes; normals and UVs have independent
 * index spaces. Transformed normals use the inverse transpose, and mirrored
 * meshes reverse their face winding so transformed front faces remain outward.
 *
 * Group names are written as `g` records before the `o` object record because several
 * readers, including r187 `OBJLoader`, treat both keywords as object starts; keeping
 * `g` first preserves the authored object name on the geometry that follows.
 */
export function exportObj(
  meshes: readonly ObjMesh[],
  materialLibraries: readonly string[] = [],
): string {
  const records = materialLibraries.map(
    (file) => "mtllib " + objLabel(file, true),
  );
  let previousGroup = "";
  let positionBase = 1,
    normalBase = 1,
    uvBase = 1;
  for (let mIdx = 0; mIdx < meshes.length; mIdx++) {
    const {
      geometry,
      transform,
      objectName = "",
      groups = [],
      material = "",
    } = meshes[mIdx];
    const { positions, normals, uvs, colors, indices, vertexCount, mode } =
      geometry;
    const slots = typeof material === "string" ? undefined : material;
    const draws = meshExportRanges(
      geometry,
      slots &&
        geometry.groups.filter(
          (group) => slots[group.materialIndex] !== undefined,
        ),
    );
    if (!draws.length) continue;
    const group = groups.map((name) => objLabel(name, true)).join(" ");
    if (group !== previousGroup) {
      // Some readers treat both g and o as object declarations. Keep o last.
      records.push("g " + group);
      previousGroup = group;
    }
    records.push("o " + objLabel(objectName));
    if (typeof material === "string")
      records.push("usemtl " + objLabel(material));

    let m0 = 1,
      m1 = 0,
      m2 = 0,
      m4 = 0,
      m5 = 1,
      m6 = 0,
      m8 = 0,
      m9 = 0,
      m10 = 1,
      m12 = 0,
      m13 = 0,
      m14 = 0;
    let n0 = 1,
      n1 = 0,
      n2 = 0,
      n3 = 0,
      n4 = 1,
      n5 = 0,
      n6 = 0,
      n7 = 0,
      n8 = 1;
    let hasNormalMatrix = false;
    let mirrored = false;
    if (transform) {
      const e = transform.elements;
      for (let i = 0; i < 16; i++) {
        const v = e[i];
        if (v - v !== 0)
          throw new RangeError(
            "OBJ mesh transforms must be finite and affine.",
          );
      }
      if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) {
        throw new RangeError("OBJ mesh transforms must be finite and affine.");
      }
      m0 = e[0];
      m1 = e[1];
      m2 = e[2];
      m4 = e[4];
      m5 = e[5];
      m6 = e[6];
      m8 = e[8];
      m9 = e[9];
      m10 = e[10];
      m12 = e[12];
      m13 = e[13];
      m14 = e[14];
      const linear = new Matrix3().setFromMatrix4(transform);
      const determinant = linear.determinant();
      mirrored = determinant < 0;
      if (normals && mode === "triangles") {
        if (determinant === 0)
          throw new RangeError(
            "OBJ normals require an invertible linear transform.",
          );
        const ne = linear.invert().transpose().elements;
        n0 = ne[0];
        n1 = ne[1];
        n2 = ne[2];
        n3 = ne[3];
        n4 = ne[4];
        n5 = ne[5];
        n6 = ne[6];
        n7 = ne[7];
        n8 = ne[8];
        hasNormalMatrix = true;
      }
    }

    const faces = mode === "triangles";
    const emitNormals = faces && normals !== undefined;
    const vColorRow = colors ? new Array<number>(7) : null;
    for (
      let i = 0, p = 0, u = 0, c = 0;
      i < vertexCount;
      i++, p += 3, u += 2, c += 4
    ) {
      let vx = positions[p];
      let vy = positions[p + 1];
      let vz = positions[p + 2];
      if (transform) {
        const x = vx,
          y = vy,
          z = vz;
        vx = m0 * x + m4 * y + m8 * z + m12;
        vy = m1 * x + m5 * y + m9 * z + m13;
        vz = m2 * x + m6 * y + m10 * z + m14;
      }
      const rvx = Math.fround(vx);
      const rvy = Math.fround(vy);
      const rvz = Math.fround(vz);
      if (rvx - rvx !== 0 || rvy - rvy !== 0 || rvz - rvz !== 0)
        throw new RangeError("OBJ attributes must fit finite float32 values.");

      if (colors && vColorRow !== null) {
        const alpha = colors[c + 3];
        if (alpha < 0 || alpha > 1)
          throw new RangeError("OBJ alpha must be in the unit range.");
        const ra = Math.fround(alpha);
        if (ra - ra !== 0)
          throw new RangeError(
            "OBJ attributes must fit finite float32 values.",
          );
        vColorRow[0] = vx;
        vColorRow[1] = vy;
        vColorRow[2] = vz;
        vColorRow[3] = objColorValue(colors[c]);
        vColorRow[4] = objColorValue(colors[c + 1]);
        vColorRow[5] = objColorValue(colors[c + 2]);
        vColorRow[6] = ra;
        records.push("v " + vColorRow.join(" "));
      } else {
        records.push(`v ${vx} ${vy} ${vz}`);
      }

      if (uvs) {
        const ru = Math.fround(uvs[u]);
        const rv = Math.fround(uvs[u + 1]);
        if (ru - ru !== 0 || rv - rv !== 0)
          throw new RangeError(
            "OBJ attributes must fit finite float32 values.",
          );
        records.push(`vt ${ru} ${rv}`);
      }

      if (emitNormals) {
        let nx = normals[p];
        let ny = normals[p + 1];
        let nz = normals[p + 2];
        if (hasNormalMatrix) {
          const x = nx,
            y = ny,
            z = nz;
          nx = n0 * x + n3 * y + n6 * z;
          ny = n1 * x + n4 * y + n7 * z;
          nz = n2 * x + n5 * y + n8 * z;
          const lenSq = nx * nx + ny * ny + nz * nz;
          if (lenSq > 0) {
            const inv = 1 / Math.sqrt(lenSq);
            nx *= inv;
            ny *= inv;
            nz *= inv;
          }
        }
        const rnx = Math.fround(nx);
        const rny = Math.fround(ny);
        const rnz = Math.fround(nz);
        if (rnx - rnx !== 0 || rny - rny !== 0 || rnz - rnz !== 0)
          throw new RangeError(
            "OBJ attributes must fit finite float32 values.",
          );
        records.push(`vn ${rnx} ${rny} ${rnz}`);
      }
    }

    for (let d = 0; d < draws.length; d++) {
      const { start, count, materialIndex } = draws[d];
      if (slots) records.push("usemtl " + objLabel(slots[materialIndex]!));
      const end = start + count;
      if (faces) {
        if (uvs && emitNormals) {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[l1] : l1;
            const i2 = indices !== undefined ? indices[l2] : l2;
            if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(
              `f ${i0 + positionBase}/${i0 + uvBase}/${i0 + normalBase} ${i1 + positionBase}/${i1 + uvBase}/${i1 + normalBase} ${i2 + positionBase}/${i2 + uvBase}/${i2 + normalBase}`,
            );
          }
        } else if (uvs) {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[l1] : l1;
            const i2 = indices !== undefined ? indices[l2] : l2;
            if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(
              `f ${i0 + positionBase}/${i0 + uvBase} ${i1 + positionBase}/${i1 + uvBase} ${i2 + positionBase}/${i2 + uvBase}`,
            );
          }
        } else if (emitNormals) {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[l1] : l1;
            const i2 = indices !== undefined ? indices[l2] : l2;
            if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(
              `f ${i0 + positionBase}//${i0 + normalBase} ${i1 + positionBase}//${i1 + normalBase} ${i2 + positionBase}//${i2 + normalBase}`,
            );
          }
        } else {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[l1] : l1;
            const i2 = indices !== undefined ? indices[l2] : l2;
            if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(
              `f ${i0 + positionBase} ${i1 + positionBase} ${i2 + positionBase}`,
            );
          }
        }
      } else if (mode === "lines") {
        if (uvs) {
          for (let i = start; i < end; i += 2) {
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[i + 1] : i + 1;
            if (i0 >= vertexCount || i1 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(
              `l ${i0 + positionBase}/${i0 + uvBase} ${i1 + positionBase}/${i1 + uvBase}`,
            );
          }
        } else {
          for (let i = start; i < end; i += 2) {
            const i0 = indices !== undefined ? indices[i] : i;
            const i1 = indices !== undefined ? indices[i + 1] : i + 1;
            if (i0 >= vertexCount || i1 >= vertexCount)
              throw new RangeError("OBJ index exceeds the vertex count.");
            records.push(`l ${i0 + positionBase} ${i1 + positionBase}`);
          }
        }
      } else {
        for (let i = start; i < end; i++) {
          const i0 = indices !== undefined ? indices[i] : i;
          if (i0 >= vertexCount)
            throw new RangeError("OBJ index exceeds the vertex count.");
          records.push(`p ${i0 + positionBase}`);
        }
      }
    }
    positionBase += vertexCount;
    if (uvs) uvBase += vertexCount;
    if (emitNormals) normalBase += vertexCount;
  }
  return records.length ? records.join("\n") + "\n" : "";
}
