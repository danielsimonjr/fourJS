import { linearToSrgb, Matrix3, Vector3, type Matrix4 } from "@fourjs/math";
import { meshExportRanges } from "./mesh-export-ranges.js";
import type { BufferGeometry, GeometryGroup } from "./buffer-geometry.js";

/** Native triangle or point geometry with an optional affine placement. */
export interface PlyMesh {
  readonly geometry: BufferGeometry;
  /** Material groups to submit in order; writes their per-face material_index when exporting triangles. */
  readonly groups?: readonly GeometryGroup[];
  readonly transform?: Matrix4;
  /** Named scalar vertex streams. Vector components may be supplied as separate properties. */
  readonly properties?: Readonly<Record<string, ArrayLike<number>>>;
}

/** PLY 1.0 output encoding. Binary formats differ only in multibyte scalar byte order. */
export type PlyFormat = "ascii" | "binary_little_endian" | "binary_big_endian";

/** Omit standard attributes or export triangle vertices as a point cloud by omitting indices. */
export interface PlyExportOptions {
  /** Preserve double precision after applying world transforms when requested. */
  readonly positionType?: "float" | "double";
  /** Store encoded RGBA as normalized bytes (default), normalized 16-bit integers or floating-point channels. */
  readonly colorType?: "uchar" | "ushort" | "float" | "double";
  /** Exclude alpha alone for RGB-only readers, or color for all channels. */
  readonly excludeAttributes?: readonly (
    "color" | "alpha" | "normal" | "uv" | "index"
  )[];
}

const scalarTypes = {
  char: [Int8Array, "setInt8"],
  uchar: [Uint8Array, "setUint8"],
  short: [Int16Array, "setInt16"],
  ushort: [Uint16Array, "setUint16"],
  int: [Int32Array, "setInt32"],
  uint: [Uint32Array, "setUint32"],
  float: [Float32Array, "setFloat32"],
  double: [Float64Array, "setFloat64"],
} as const;
type PropertyType = keyof typeof scalarTypes;
function propertyType(values: ArrayLike<number>): PropertyType {
  for (const name of Object.keys(scalarTypes) as PropertyType[])
    if (values instanceof scalarTypes[name][0]) return name;
  return "double";
}

interface Writer {
  property(value: number, type: PropertyType): void;
  float(value: number): void;
  byte(value: number): void;
  index(value: number): void;
  endRecord(): void;
  finish(): string | ArrayBuffer;
}

/** Builds an ASCII row writer or an endian-aware writer over the exact binary output allocation. */
function createWriter(
  header: string,
  format: PlyFormat,
  bodyBytes: number,
): Writer {
  if (format === "ascii") {
    const rows = [header];
    const row: number[] = [];
    const scalar = (value: number): void => {
      row.push(value);
    };
    return {
      property: scalar,
      float: scalar,
      byte: scalar,
      index: scalar,
      endRecord() {
        rows.push(row.join(" ") + "\n");
        row.length = 0;
      },
      finish: () => rows.join(""),
    };
  }
  const output = new ArrayBuffer(header.length + bodyBytes);
  const data = new DataView(output);
  let offset = 0;
  for (const c of header) data.setUint8(offset++, c.charCodeAt(0));
  const little = format === "binary_little_endian";
  return {
    property(value, type) {
      const [ArrayType, method] = scalarTypes[type];
      data[method](offset, value, little);
      offset += ArrayType.BYTES_PER_ELEMENT;
    },
    float(value) {
      data.setFloat32(offset, value, little);
      offset += 4;
    },
    byte(value) {
      data.setUint8(offset++, value);
    },
    index(value) {
      data.setInt32(offset, value, little);
      offset += 4;
    },
    endRecord() {},
    finish: () => output,
  };
}

/** Rounds attributes to the declared PLY float width and refuses unrepresentable coordinates. */
function finiteFloat(value: number): number {
  const f = Math.fround(value);
  if (!Number.isFinite(f))
    throw new RangeError("PLY attributes must fit finite float32 values.");
  return f;
}

/**
 * Writes native triangle and point geometries to a PLY 1.0 file. Triangle meshes
 * share one vertex index space. Indexed points are written in draw order,
 * including repeated samples. Missing normals and UVs use zero, missing
 * colors use opaque white. RGB channels use sRGB and alpha is linear.
 */
export function exportPly(
  meshes: readonly PlyMesh[],
  format?: "ascii",
  options?: PlyExportOptions,
): string;
export function exportPly(
  meshes: readonly PlyMesh[],
  format: Exclude<PlyFormat, "ascii">,
  options?: PlyExportOptions,
): ArrayBuffer;
export function exportPly(
  meshes: readonly PlyMesh[],
  format: PlyFormat,
  options?: PlyExportOptions,
): string | ArrayBuffer;
export function exportPly(
  meshes: readonly PlyMesh[],
  format: PlyFormat = "ascii",
  options: PlyExportOptions = {},
): string | ArrayBuffer {
  if (!["ascii", "binary_little_endian", "binary_big_endian"].includes(format))
    throw new RangeError("Unknown PLY encoding.");
  const positionType = options.positionType ?? "float";
  if (positionType !== "float" && positionType !== "double")
    throw new RangeError("Unknown PLY position storage type.");
  const colorType = options.colorType ?? "uchar";
  if (!["uchar", "ushort", "float", "double"].includes(colorType))
    throw new RangeError("Unknown PLY color storage type.");
  const exclude = new Set(options.excludeAttributes);
  const channels = exclude.has("alpha")
    ? ["red", "green", "blue"]
    : ["red", "green", "blue", "alpha"];
  const submissions = meshes
    .map((mesh) => {
      if (mesh.geometry.mode === "lines")
        throw new RangeError("PLY export does not support line topology.");
      return { ...mesh, draws: meshExportRanges(mesh.geometry, mesh.groups) };
    })
    .filter((mesh) => mesh.draws.length);
  const writeFaces =
    submissions.length > 0 &&
    submissions.every((mesh) => mesh.geometry.mode === "triangles") &&
    !exclude.has("index");
  const writeMaterials =
    writeFaces && submissions.some((mesh) => mesh.groups !== undefined);
  const properties = new Map<string, PropertyType>();
  let vertices = 0,
    faces = 0,
    normals = false,
    uvs = false,
    colors = false;
  const prepared = submissions.map(
    ({ geometry, transform, properties: streams, groups, draws }) => {
      const drawn = draws.reduce((total, range) => total + range.count, 0);
      const full =
        !groups && draws[0].start === 0 && drawn === geometry.drawCount;
      // Explicit point-cloud export retains authored vertex order for an unrestricted
      // triangle mesh. Restricted point exports follow only the submitted corners.
      const indexedVertices =
        geometry.mode === "points" || (!writeFaces && !full);
      const vertexRuns = indexedVertices
        ? draws
        : [{ start: 0, count: geometry.vertexCount }];
      const vertexCount = indexedVertices ? drawn : geometry.vertexCount;
      vertices += vertexCount;
      if (writeFaces) faces += drawn / 3;
      normals ||= !exclude.has("normal") && !!geometry.normals;
      uvs ||= !exclude.has("uv") && !!geometry.uvs;
      colors ||= !exclude.has("color") && !!geometry.colors;
      for (const [name, values] of Object.entries(streams ?? {})) {
        if (
          !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
          /^(x|y|z|nx|ny|nz|s|t|red|green|blue|alpha)$/.test(name)
        )
          throw new RangeError("Invalid or reserved PLY property name.");
        if (values.length !== geometry.vertexCount)
          throw new RangeError("PLY properties require one value per vertex.");
        const type = propertyType(values);
        properties.set(
          name,
          properties.has(name) && properties.get(name) !== type
            ? "double"
            : type,
        );
      }
      let mirrored = false,
        normalMatrix: Matrix3 | undefined;
      if (transform) {
        const e = transform.elements;
        if (
          !e.every(Number.isFinite) ||
          e[3] !== 0 ||
          e[7] !== 0 ||
          e[11] !== 0 ||
          e[15] !== 1
        )
          throw new RangeError("PLY transforms must be finite and affine.");
        const linear = new Matrix3().setFromMatrix4(transform);
        const det = linear.determinant();
        mirrored = det < 0;
        if (!exclude.has("normal") && geometry.normals) {
          if (det === 0)
            throw new RangeError(
              "PLY normals require an invertible transform.",
            );
          normalMatrix = linear.invert().transpose();
        }
      }
      return {
        geometry,
        transform,
        normalMatrix,
        mirrored,
        streams,
        draws,
        vertexRuns,
        vertexCount,
        indexedVertices,
      };
    },
  );
  if (vertices > 0x80000000)
    throw new RangeError("PLY face indices must fit signed 32-bit integers.");
  const header = [
    "ply",
    "format " + format + " 1.0",
    "element vertex " + vertices,
  ];
  for (const name of ["x", "y", "z"])
    header.push("property " + positionType + " " + name);
  const floatFields: string[] = [];
  if (normals) floatFields.push("nx", "ny", "nz");
  if (uvs) floatFields.push("s", "t");
  for (const name of floatFields) header.push("property float " + name);
  if (colors)
    for (const name of channels)
      header.push("property " + colorType + " " + name);
  let propertyBytes = 0;
  for (const [name, type] of properties) {
    header.push("property " + type + " " + name);
    propertyBytes += scalarTypes[type][0].BYTES_PER_ELEMENT;
  }
  if (writeFaces)
    header.push(
      "element face " + faces,
      "property list uchar int vertex_indices",
    );
  if (writeMaterials) header.push("property uint material_index");
  header.push("end_header", "");
  const writer = createWriter(
    header.join("\n"),
    format,
    vertices *
      (3 * scalarTypes[positionType][0].BYTES_PER_ELEMENT +
        4 * floatFields.length +
        propertyBytes +
        (colors
          ? channels.length * scalarTypes[colorType][0].BYTES_PER_ELEMENT
          : 0)) +
      faces * (writeMaterials ? 17 : 13),
  );
  const v = new Vector3();
  const writeVector = (): void => {
    writer.float(finiteFloat(v.x));
    writer.float(finiteFloat(v.y));
    writer.float(finiteFloat(v.z));
  };
  for (const {
    geometry,
    transform,
    normalMatrix,
    streams,
    vertexRuns,
    indexedVertices,
  } of prepared) {
    for (const { start, count } of vertexRuns) {
      for (let i = start; i < start + count; i++) {
        const j = indexedVertices ? (geometry.indices?.[i] ?? i) : i;
        if (j >= geometry.vertexCount)
          throw new RangeError("PLY index exceeds the vertex count.");
        const k = 3 * j;
        v.set(
          geometry.positions[k],
          geometry.positions[k + 1],
          geometry.positions[k + 2],
        );
        if (transform) v.applyMatrix4(transform);
        if (positionType === "double") {
          if (![v.x, v.y, v.z].every(Number.isFinite))
            throw new RangeError("PLY positions must be finite.");
          writer.property(v.x, "double");
          writer.property(v.y, "double");
          writer.property(v.z, "double");
        } else writeVector();
        if (normals) {
          const n = geometry.normals;
          v.set(n?.[k] ?? 0, n?.[k + 1] ?? 0, n?.[k + 2] ?? 0);
          if (normalMatrix) v.applyNormalMatrix(normalMatrix);
          writeVector();
        }
        if (uvs) {
          writer.float(finiteFloat(geometry.uvs?.[2 * j] ?? 0));
          writer.float(finiteFloat(geometry.uvs?.[2 * j + 1] ?? 0));
        }
        if (colors)
          for (let c = 0; c < channels.length; c++) {
            const value = geometry.colors?.[4 * j + c] ?? 1;
            if (!(value >= 0 && value <= 1))
              throw new RangeError("PLY colors must be in the unit range.");
            const encoded = c === 3 ? value : linearToSrgb(value);
            if (colorType === "float") writer.float(Math.fround(encoded));
            else if (colorType === "double")
              writer.property(encoded, colorType);
            else
              writer.property(
                Math.round(encoded * (colorType === "ushort" ? 65535 : 255)),
                colorType,
              );
          }
        for (const [name, type] of properties) {
          const value =
            streams && Object.hasOwn(streams, name) ? streams[name][j] : 0;
          if (!Number.isFinite(value))
            throw new RangeError("Custom PLY properties must be finite.");
          writer.property(value, type);
        }
        writer.endRecord();
      }
    }
  }
  if (writeFaces) {
    let base = 0;
    for (const { geometry, mirrored, draws, vertexCount } of prepared) {
      for (const { start, count, materialIndex } of draws) {
        if (
          writeMaterials &&
          (!Number.isInteger(materialIndex) ||
            materialIndex < 0 ||
            materialIndex > 0xffffffff)
        )
          throw new RangeError(
            "PLY face material indices must fit an unsigned 32-bit integer.",
          );
        for (let i = start; i < start + count; i += 3) {
          writer.byte(3);
          for (let corner = 0; corner < 3; corner++) {
            const local = i + (mirrored && corner > 0 ? 3 - corner : corner);
            const index = geometry.indices?.[local] ?? local;
            if (index >= geometry.vertexCount)
              throw new RangeError("PLY index exceeds the vertex count.");
            writer.index(base + index);
          }
          if (writeMaterials) writer.property(materialIndex, "uint");
          writer.endRecord();
        }
      }
      base += vertexCount;
    }
  }
  return writer.finish();
}
