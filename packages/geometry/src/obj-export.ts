import { Matrix3, Vector3, type Matrix4 } from "@fourjs/math";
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

/** Writes numbers that a native float32 vertex attribute can represent. */
function objNumber(value: number, preservePrecision = false): string {
  const rounded = Math.fround(value);
  if (!Number.isFinite(rounded))
    throw new RangeError("OBJ attributes must fit finite float32 values.");
  return String(preservePrecision ? value : rounded);
}

/** Encodes a linear unit-range vertex color channel for OBJ's sRGB color extension. */
function objColor(value: number): string {
  if (value < 0 || value > 1)
    throw new RangeError("OBJ vertex colors must be in the unit range.");
  return objNumber(
    value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055,
  );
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
  const vertex = new Vector3();
  let previousGroup = "";
  let positionBase = 1,
    normalBase = 1,
    uvBase = 1;
  for (const {
    geometry,
    transform,
    objectName = "",
    groups = [],
    material = "",
  } of meshes) {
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
    let normalMatrix: Matrix3 | undefined;
    let mirrored = false;
    if (transform) {
      const e = transform.elements;
      if (
        ![...e].every(Number.isFinite) ||
        e[3] !== 0 ||
        e[7] !== 0 ||
        e[11] !== 0 ||
        e[15] !== 1
      ) {
        throw new RangeError("OBJ mesh transforms must be finite and affine.");
      }
      const linear = new Matrix3().setFromMatrix4(transform);
      const determinant = linear.determinant();
      mirrored = determinant < 0;
      if (normals && mode === "triangles") {
        if (determinant === 0)
          throw new RangeError(
            "OBJ normals require an invertible linear transform.",
          );
        normalMatrix = linear.invert().transpose();
      }
    }
    for (let i = 0; i < vertexCount; i++) {
      const offset = i * 3;
      vertex.set(
        positions[offset],
        positions[offset + 1],
        positions[offset + 2],
      );
      if (transform) vertex.applyMatrix4(transform);
      let line =
        "v " +
        [vertex.x, vertex.y, vertex.z].map((v) => objNumber(v, true)).join(" ");
      if (colors) {
        const k = 4 * i;
        const alpha = colors[k + 3];
        if (alpha < 0 || alpha > 1)
          throw new RangeError("OBJ alpha must be in the unit range.");
        line +=
          " " +
          [
            objColor(colors[k]),
            objColor(colors[k + 1]),
            objColor(colors[k + 2]),
            objNumber(alpha),
          ].join(" ");
      }
      records.push(line);
      if (uvs)
        records.push(
          "vt " + objNumber(uvs[i * 2]) + " " + objNumber(uvs[i * 2 + 1]),
        );
      if (mode === "triangles" && normals) {
        const x = normals[offset],
          y = normals[offset + 1],
          z = normals[offset + 2];
        vertex.set(x, y, z);
        if (normalMatrix) {
          const e = normalMatrix.elements;
          vertex
            .set(
              e[0] * x + e[3] * y + e[6] * z,
              e[1] * x + e[4] * y + e[7] * z,
              e[2] * x + e[5] * y + e[8] * z,
            )
            .normalize();
        }
        records.push(
          "vn " +
            [vertex.x, vertex.y, vertex.z].map((v) => objNumber(v)).join(" "),
        );
      }
    }
    const faces = mode === "triangles";
    const width = faces ? 3 : mode === "lines" ? 2 : 1;
    for (const { start, count, materialIndex } of draws) {
      if (slots) records.push("usemtl " + objLabel(slots[materialIndex]!));
      for (let i = start; i < start + count; i += width) {
        let record = faces ? "f" : mode === "lines" ? "l" : "p";
        for (let corner = 0; corner < width; corner++) {
          const local =
            i + (faces && mirrored && corner > 0 ? 3 - corner : corner);
          const index = indices?.[local] ?? local;
          if (index >= vertexCount)
            throw new RangeError("OBJ index exceeds the vertex count.");
          record += " " + String(index + positionBase);
          if (mode !== "points" && (uvs || (faces && normals)))
            record += "/" + (uvs ? String(index + uvBase) : "");
          if (faces && normals) record += "/" + String(index + normalBase);
        }
        records.push(record);
      }
    }
    positionBase += vertexCount;
    if (uvs) uvBase += vertexCount;
    if (faces && normals) normalBase += vertexCount;
  }
  return records.length ? records.join("\n") + "\n" : "";
}
