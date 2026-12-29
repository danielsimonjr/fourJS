import { linearToSrgb, Matrix3, type Matrix4 } from "@fourjs/math";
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

const scalarBytes = {
  char: 1,
  uchar: 1,
  short: 2,
  ushort: 2,
  int: 4,
  uint: 4,
  float: 4,
  double: 8,
} as const;
type PropertyType = keyof typeof scalarBytes;

interface PreparedPlyMesh {
  readonly geometry: BufferGeometry;
  readonly transform: Matrix4 | undefined;
  readonly normalMatrix: Matrix3 | undefined;
  readonly mirrored: boolean;
  readonly streams: Readonly<Record<string, ArrayLike<number>>> | undefined;
  readonly draws: ReturnType<typeof meshExportRanges>;
  readonly vertexRuns: readonly {
    readonly start: number;
    readonly count: number;
  }[];
  readonly vertexCount: number;
  readonly indexedVertices: boolean;
}

function propertyType(values: ArrayLike<number>): PropertyType {
  if (values instanceof Float32Array) return "float";
  if (values instanceof Float64Array) return "double";
  if (values instanceof Uint8Array) return "uchar";
  if (values instanceof Int32Array) return "int";
  if (values instanceof Uint32Array) return "uint";
  if (values instanceof Uint16Array) return "ushort";
  if (values instanceof Int16Array) return "short";
  if (values instanceof Int8Array) return "char";
  return "double";
}

function writeBinaryProperty(
  data: DataView,
  offset: number,
  value: number,
  type: PropertyType,
  little: boolean,
): number {
  switch (type) {
    case "char":
      data.setInt8(offset, value);
      return offset + 1;
    case "uchar":
      data.setUint8(offset, value);
      return offset + 1;
    case "short":
      data.setInt16(offset, value, little);
      return offset + 2;
    case "ushort":
      data.setUint16(offset, value, little);
      return offset + 2;
    case "int":
      data.setInt32(offset, value, little);
      return offset + 4;
    case "uint":
      data.setUint32(offset, value, little);
      return offset + 4;
    case "float":
      data.setFloat32(offset, value, little);
      return offset + 4;
    case "double":
      data.setFloat64(offset, value, little);
      return offset + 8;
  }
}

/** Rounds attributes to the declared PLY float width and refuses unrepresentable coordinates. */
function finiteFloat(value: number): number {
  const f = Math.fround(value);
  if (f - f !== 0)
    throw new RangeError("PLY attributes must fit finite float32 values.");
  return f;
}

function writePlyAscii(
  headerLines: string[],
  prepared: readonly PreparedPlyMesh[],
  posDouble: boolean,
  normals: boolean,
  uvs: boolean,
  colors: boolean,
  channelCount: number,
  colorType: "uchar" | "ushort" | "float" | "double",
  propList: readonly [string, PropertyType][],
  writeFaces: boolean,
  writeMaterials: boolean,
): string {
  const rows = headerLines;
  const propCount = propList.length;
  const colorScale = colorType === "ushort" ? 65535 : 255;
  const rowWidth =
    3 +
    (normals ? 3 : 0) +
    (uvs ? 2 : 0) +
    (colors ? channelCount : 0) +
    propCount;
  const row = new Array<number>(rowWidth);

  for (let pIdx = 0; pIdx < prepared.length; pIdx++) {
    const {
      geometry,
      transform,
      normalMatrix,
      streams,
      vertexRuns,
      indexedVertices,
    } = prepared[pIdx];
    const posArr = geometry.positions;
    const normArr = geometry.normals;
    const uvArr = geometry.uvs;
    const colArr = geometry.colors;
    const idxArr = geometry.indices;
    const vc = geometry.vertexCount;
    const te = transform?.elements;
    const m0 = te ? te[0] : 1,
      m1 = te ? te[1] : 0,
      m2 = te ? te[2] : 0,
      m4 = te ? te[4] : 0,
      m5 = te ? te[5] : 1,
      m6 = te ? te[6] : 0,
      m8 = te ? te[8] : 0,
      m9 = te ? te[9] : 0,
      m10 = te ? te[10] : 1,
      m12 = te ? te[12] : 0,
      m13 = te ? te[13] : 0,
      m14 = te ? te[14] : 0;
    const ne = normalMatrix?.elements;
    const n0 = ne ? ne[0] : 1,
      n1 = ne ? ne[1] : 0,
      n2 = ne ? ne[2] : 0,
      n3 = ne ? ne[3] : 0,
      n4 = ne ? ne[4] : 1,
      n5 = ne ? ne[5] : 0,
      n6 = ne ? ne[6] : 0,
      n7 = ne ? ne[7] : 0,
      n8 = ne ? ne[8] : 1;

    const resolvedProps: (ArrayLike<number> | null)[] | null =
      propCount > 0
        ? propList.map(([name]) =>
            streams && Object.hasOwn(streams, name) ? streams[name] : null,
          )
        : null;

    for (let r = 0; r < vertexRuns.length; r++) {
      const { start, count } = vertexRuns[r];
      const end = start + count;
      for (let i = start; i < end; i++) {
        const j = indexedVertices ? (idxArr !== undefined ? idxArr[i] : i) : i;
        if (j >= vc)
          throw new RangeError("PLY index exceeds the vertex count.");
        const k = 3 * j;
        let vx = posArr[k];
        let vy = posArr[k + 1];
        let vz = posArr[k + 2];
        if (te) {
          const x = vx,
            y = vy,
            z = vz;
          vx = m0 * x + m4 * y + m8 * z + m12;
          vy = m1 * x + m5 * y + m9 * z + m13;
          vz = m2 * x + m6 * y + m10 * z + m14;
        }
        let col = 0;
        if (posDouble) {
          if (vx - vx !== 0 || vy - vy !== 0 || vz - vz !== 0)
            throw new RangeError("PLY positions must be finite.");
          row[col++] = vx;
          row[col++] = vy;
          row[col++] = vz;
        } else {
          row[col++] = finiteFloat(vx);
          row[col++] = finiteFloat(vy);
          row[col++] = finiteFloat(vz);
        }

        if (normals) {
          let nx = normArr ? normArr[k] : 0;
          let ny = normArr ? normArr[k + 1] : 0;
          let nz = normArr ? normArr[k + 2] : 0;
          if (ne) {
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
          row[col++] = finiteFloat(nx);
          row[col++] = finiteFloat(ny);
          row[col++] = finiteFloat(nz);
        }

        if (uvs) {
          row[col++] = finiteFloat(uvArr ? uvArr[2 * j] : 0);
          row[col++] = finiteFloat(uvArr ? uvArr[2 * j + 1] : 0);
        }

        if (colors) {
          const cBase = 4 * j;
          for (let c = 0; c < channelCount; c++) {
            const value = colArr ? colArr[cBase + c] : 1;
            if (!(value >= 0 && value <= 1))
              throw new RangeError("PLY colors must be in the unit range.");
            const encoded = c === 3 ? value : linearToSrgb(value);
            if (colorType === "float") row[col++] = Math.fround(encoded);
            else if (colorType === "double") row[col++] = encoded;
            else row[col++] = Math.round(encoded * colorScale);
          }
        }

        if (resolvedProps !== null) {
          for (let p = 0; p < propCount; p++) {
            const arr = resolvedProps[p];
            const value = arr !== null ? arr[j] : 0;
            if (value - value !== 0)
              throw new RangeError("Custom PLY properties must be finite.");
            row[col++] = value;
          }
        }

        rows.push(row.join(" "));
      }
    }
  }

  if (writeFaces) {
    let base = 0;
    for (let pIdx = 0; pIdx < prepared.length; pIdx++) {
      const { geometry, mirrored, draws, vertexCount } = prepared[pIdx];
      const idxArr = geometry.indices;
      const vc = geometry.vertexCount;
      for (let d = 0; d < draws.length; d++) {
        const { start, count, materialIndex } = draws[d];
        if (
          writeMaterials &&
          (!Number.isInteger(materialIndex) ||
            materialIndex < 0 ||
            materialIndex > 0xffffffff)
        )
          throw new RangeError(
            "PLY face material indices must fit an unsigned 32-bit integer.",
          );
        const end = start + count;
        if (writeMaterials) {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = idxArr !== undefined ? idxArr[i] : i;
            const i1 = idxArr !== undefined ? idxArr[l1] : l1;
            const i2 = idxArr !== undefined ? idxArr[l2] : l2;
            if (i0 >= vc || i1 >= vc || i2 >= vc)
              throw new RangeError("PLY index exceeds the vertex count.");
            rows.push(
              `3 ${base + i0} ${base + i1} ${base + i2} ${materialIndex}`,
            );
          }
        } else {
          for (let i = start; i < end; i += 3) {
            const l1 = mirrored ? i + 2 : i + 1;
            const l2 = mirrored ? i + 1 : i + 2;
            const i0 = idxArr !== undefined ? idxArr[i] : i;
            const i1 = idxArr !== undefined ? idxArr[l1] : l1;
            const i2 = idxArr !== undefined ? idxArr[l2] : l2;
            if (i0 >= vc || i1 >= vc || i2 >= vc)
              throw new RangeError("PLY index exceeds the vertex count.");
            rows.push(`3 ${base + i0} ${base + i1} ${base + i2}`);
          }
        }
      }
      base += vertexCount;
    }
  }
  return rows.join("\n") + "\n";
}

function writePlyBinary(
  headerStr: string,
  bodyBytes: number,
  little: boolean,
  prepared: readonly PreparedPlyMesh[],
  posDouble: boolean,
  normals: boolean,
  uvs: boolean,
  colors: boolean,
  channelCount: number,
  colorType: "uchar" | "ushort" | "float" | "double",
  propList: readonly [string, PropertyType][],
  writeFaces: boolean,
  writeMaterials: boolean,
): ArrayBuffer {
  const output = new ArrayBuffer(headerStr.length + bodyBytes);
  const u8 = new Uint8Array(output);
  const data = new DataView(output);
  let offset = 0;
  for (let i = 0; i < headerStr.length; i++)
    u8[offset++] = headerStr.charCodeAt(i);
  const propCount = propList.length;
  const colorScale = colorType === "ushort" ? 65535 : 255;

  for (let pIdx = 0; pIdx < prepared.length; pIdx++) {
    const {
      geometry,
      transform,
      normalMatrix,
      streams,
      vertexRuns,
      indexedVertices,
    } = prepared[pIdx];
    const posArr = geometry.positions;
    const normArr = geometry.normals;
    const uvArr = geometry.uvs;
    const colArr = geometry.colors;
    const idxArr = geometry.indices;
    const vc = geometry.vertexCount;
    const te = transform?.elements;
    const m0 = te ? te[0] : 1,
      m1 = te ? te[1] : 0,
      m2 = te ? te[2] : 0,
      m4 = te ? te[4] : 0,
      m5 = te ? te[5] : 1,
      m6 = te ? te[6] : 0,
      m8 = te ? te[8] : 0,
      m9 = te ? te[9] : 0,
      m10 = te ? te[10] : 1,
      m12 = te ? te[12] : 0,
      m13 = te ? te[13] : 0,
      m14 = te ? te[14] : 0;
    const ne = normalMatrix?.elements;
    const n0 = ne ? ne[0] : 1,
      n1 = ne ? ne[1] : 0,
      n2 = ne ? ne[2] : 0,
      n3 = ne ? ne[3] : 0,
      n4 = ne ? ne[4] : 1,
      n5 = ne ? ne[5] : 0,
      n6 = ne ? ne[6] : 0,
      n7 = ne ? ne[7] : 0,
      n8 = ne ? ne[8] : 1;

    const resolvedProps: (ArrayLike<number> | null)[] | null =
      propCount > 0
        ? propList.map(([name]) =>
            streams && Object.hasOwn(streams, name) ? streams[name] : null,
          )
        : null;

    for (let r = 0; r < vertexRuns.length; r++) {
      const { start, count } = vertexRuns[r];
      const end = start + count;
      for (let i = start; i < end; i++) {
        const j = indexedVertices ? (idxArr !== undefined ? idxArr[i] : i) : i;
        if (j >= vc)
          throw new RangeError("PLY index exceeds the vertex count.");
        const k = 3 * j;
        let vx = posArr[k];
        let vy = posArr[k + 1];
        let vz = posArr[k + 2];
        if (te) {
          const x = vx,
            y = vy,
            z = vz;
          vx = m0 * x + m4 * y + m8 * z + m12;
          vy = m1 * x + m5 * y + m9 * z + m13;
          vz = m2 * x + m6 * y + m10 * z + m14;
        }
        if (posDouble) {
          if (vx - vx !== 0 || vy - vy !== 0 || vz - vz !== 0)
            throw new RangeError("PLY positions must be finite.");
          data.setFloat64(offset, vx, little);
          data.setFloat64(offset + 8, vy, little);
          data.setFloat64(offset + 16, vz, little);
          offset += 24;
        } else {
          data.setFloat32(offset, finiteFloat(vx), little);
          data.setFloat32(offset + 4, finiteFloat(vy), little);
          data.setFloat32(offset + 8, finiteFloat(vz), little);
          offset += 12;
        }

        if (normals) {
          let nx = normArr ? normArr[k] : 0;
          let ny = normArr ? normArr[k + 1] : 0;
          let nz = normArr ? normArr[k + 2] : 0;
          if (ne) {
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
          data.setFloat32(offset, finiteFloat(nx), little);
          data.setFloat32(offset + 4, finiteFloat(ny), little);
          data.setFloat32(offset + 8, finiteFloat(nz), little);
          offset += 12;
        }

        if (uvs) {
          data.setFloat32(
            offset,
            finiteFloat(uvArr ? uvArr[2 * j] : 0),
            little,
          );
          data.setFloat32(
            offset + 4,
            finiteFloat(uvArr ? uvArr[2 * j + 1] : 0),
            little,
          );
          offset += 8;
        }

        if (colors) {
          const cBase = 4 * j;
          if (colorType === "uchar") {
            for (let c = 0; c < channelCount; c++) {
              const value = colArr ? colArr[cBase + c] : 1;
              if (!(value >= 0 && value <= 1))
                throw new RangeError("PLY colors must be in the unit range.");
              const encoded = c === 3 ? value : linearToSrgb(value);
              u8[offset++] = Math.round(encoded * 255);
            }
          } else if (colorType === "ushort") {
            for (let c = 0; c < channelCount; c++) {
              const value = colArr ? colArr[cBase + c] : 1;
              if (!(value >= 0 && value <= 1))
                throw new RangeError("PLY colors must be in the unit range.");
              const encoded = c === 3 ? value : linearToSrgb(value);
              data.setUint16(offset, Math.round(encoded * colorScale), little);
              offset += 2;
            }
          } else if (colorType === "float") {
            for (let c = 0; c < channelCount; c++) {
              const value = colArr ? colArr[cBase + c] : 1;
              if (!(value >= 0 && value <= 1))
                throw new RangeError("PLY colors must be in the unit range.");
              const encoded = c === 3 ? value : linearToSrgb(value);
              data.setFloat32(offset, Math.fround(encoded), little);
              offset += 4;
            }
          } else {
            for (let c = 0; c < channelCount; c++) {
              const value = colArr ? colArr[cBase + c] : 1;
              if (!(value >= 0 && value <= 1))
                throw new RangeError("PLY colors must be in the unit range.");
              const encoded = c === 3 ? value : linearToSrgb(value);
              data.setFloat64(offset, encoded, little);
              offset += 8;
            }
          }
        }

        if (resolvedProps !== null) {
          for (let p = 0; p < propCount; p++) {
            const arr = resolvedProps[p];
            const value = arr !== null ? arr[j] : 0;
            if (value - value !== 0)
              throw new RangeError("Custom PLY properties must be finite.");
            offset = writeBinaryProperty(
              data,
              offset,
              value,
              propList[p][1],
              little,
            );
          }
        }
      }
    }
  }

  if (writeFaces) {
    let base = 0;
    for (let pIdx = 0; pIdx < prepared.length; pIdx++) {
      const { geometry, mirrored, draws, vertexCount } = prepared[pIdx];
      const idxArr = geometry.indices;
      const vc = geometry.vertexCount;
      for (let d = 0; d < draws.length; d++) {
        const { start, count, materialIndex } = draws[d];
        if (
          writeMaterials &&
          (!Number.isInteger(materialIndex) ||
            materialIndex < 0 ||
            materialIndex > 0xffffffff)
        )
          throw new RangeError(
            "PLY face material indices must fit an unsigned 32-bit integer.",
          );
        const end = start + count;
        for (let i = start; i < end; i += 3) {
          const l1 = mirrored ? i + 2 : i + 1;
          const l2 = mirrored ? i + 1 : i + 2;
          const i0 = idxArr !== undefined ? idxArr[i] : i;
          const i1 = idxArr !== undefined ? idxArr[l1] : l1;
          const i2 = idxArr !== undefined ? idxArr[l2] : l2;
          if (i0 >= vc || i1 >= vc || i2 >= vc)
            throw new RangeError("PLY index exceeds the vertex count.");
          u8[offset++] = 3;
          data.setInt32(offset, base + i0, little);
          data.setInt32(offset + 4, base + i1, little);
          data.setInt32(offset + 8, base + i2, little);
          offset += 12;
          if (writeMaterials) {
            data.setUint32(offset, materialIndex, little);
            offset += 4;
          }
        }
      }
      base += vertexCount;
    }
  }
  return output;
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
  if (
    format !== "ascii" &&
    format !== "binary_little_endian" &&
    format !== "binary_big_endian"
  )
    throw new RangeError("Unknown PLY encoding.");
  const positionType = options.positionType ?? "float";
  if (positionType !== "float" && positionType !== "double")
    throw new RangeError("Unknown PLY position storage type.");
  const colorType = options.colorType ?? "uchar";
  if (
    colorType !== "uchar" &&
    colorType !== "ushort" &&
    colorType !== "float" &&
    colorType !== "double"
  )
    throw new RangeError("Unknown PLY color storage type.");
  const exclude = new Set(options.excludeAttributes);
  const includeAlpha = !exclude.has("alpha");
  const channelCount = includeAlpha ? 4 : 3;
  const channels = includeAlpha
    ? ["red", "green", "blue", "alpha"]
    : ["red", "green", "blue"];

  const submissions: (PlyMesh & {
    draws: ReturnType<typeof meshExportRanges>;
  })[] = [];
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (mesh.geometry.mode === "lines")
      throw new RangeError("PLY export does not support line topology.");
    const draws = meshExportRanges(mesh.geometry, mesh.groups);
    if (draws.length) submissions.push({ ...mesh, draws });
  }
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

  const prepared: PreparedPlyMesh[] = submissions.map(
    ({ geometry, transform, properties: streams, groups, draws }) => {
      let drawn = 0;
      for (let d = 0; d < draws.length; d++) drawn += draws[d].count;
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
      if (streams) {
        for (const [name, values] of Object.entries(streams)) {
          if (
            !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
            /^(x|y|z|nx|ny|nz|s|t|red|green|blue|alpha)$/.test(name)
          )
            throw new RangeError("Invalid or reserved PLY property name.");
          if (values.length !== geometry.vertexCount)
            throw new RangeError(
              "PLY properties require one value per vertex.",
            );
          const type = propertyType(values);
          properties.set(
            name,
            properties.has(name) && properties.get(name) !== type
              ? "double"
              : type,
          );
        }
      }
      let mirrored = false,
        normalMatrix: Matrix3 | undefined;
      if (transform) {
        const e = transform.elements;
        for (let i = 0; i < 16; i++) {
          const v = e[i];
          if (v - v !== 0)
            throw new RangeError("PLY transforms must be finite and affine.");
        }
        if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1)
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

  const headerLines = [
    "ply",
    "format " + format + " 1.0",
    "element vertex " + vertices,
    "property " + positionType + " x",
    "property " + positionType + " y",
    "property " + positionType + " z",
  ];
  let floatFieldCount = 0;
  if (normals) {
    headerLines.push(
      "property float nx",
      "property float ny",
      "property float nz",
    );
    floatFieldCount += 3;
  }
  if (uvs) {
    headerLines.push("property float s", "property float t");
    floatFieldCount += 2;
  }
  if (colors) {
    for (let c = 0; c < channels.length; c++)
      headerLines.push("property " + colorType + " " + channels[c]);
  }
  const propList: [string, PropertyType][] = [];
  let propertyBytes = 0;
  for (const [name, type] of properties) {
    headerLines.push("property " + type + " " + name);
    propertyBytes += scalarBytes[type];
    propList.push([name, type]);
  }
  if (writeFaces)
    headerLines.push(
      "element face " + faces,
      "property list uchar int vertex_indices",
    );
  if (writeMaterials) headerLines.push("property uint material_index");
  headerLines.push("end_header");

  const posDouble = positionType === "double";

  if (format === "ascii") {
    return writePlyAscii(
      headerLines,
      prepared,
      posDouble,
      normals,
      uvs,
      colors,
      channelCount,
      colorType,
      propList,
      writeFaces,
      writeMaterials,
    );
  }

  const headerStr = headerLines.join("\n") + "\n";
  const bodyBytes =
    vertices *
      (3 * scalarBytes[positionType] +
        4 * floatFieldCount +
        propertyBytes +
        (colors ? channelCount * scalarBytes[colorType] : 0)) +
    faces * (writeMaterials ? 17 : 13);
  return writePlyBinary(
    headerStr,
    bodyBytes,
    format === "binary_little_endian",
    prepared,
    posDouble,
    normals,
    uvs,
    colors,
    channelCount,
    colorType,
    propList,
    writeFaces,
    writeMaterials,
  );
}
