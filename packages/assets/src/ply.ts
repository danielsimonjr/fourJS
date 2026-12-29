import { readBoundedBytes } from "./bounded-body.js";
import { latin1 } from "./latin1.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

const scalarArrays = {
  int8: Int8Array,
  uint8: Uint8Array,
  int16: Int16Array,
  uint16: Uint16Array,
  int32: Int32Array,
  uint32: Uint32Array,
  float32: Float32Array,
  float64: Float64Array,
};
/** A decoded custom property with the scalar width declared in the PLY header. */
export type PlyPropertyArray = InstanceType<
  (typeof scalarArrays)[keyof typeof scalarArrays]
>;

/** Native geometry attributes decoded from a polygon mesh or a vertex-only PLY file. */
export interface PlyAsset {
  /** Requested streams in vertex-major component order, aligned with the decoded positions. */
  readonly properties?: Readonly<Record<string, PlyPropertyArray>>;
  /** Components per requested stream, provided when a component mapping was used. */
  readonly propertySizes?: Readonly<Record<string, number>>;
  /** Optional material_index of each decoded triangle, repeated for triangulated source polygons. */
  readonly materialIndices?: Uint32Array;
  readonly mode: "triangles" | "points";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly indices?: Uint16Array | Uint32Array;
}

/** Limits on encoded PLY bytes and the typed streams allocated during decoding. */
export type PlyLoaderOptions = Pick<
  MeshLoaderOptions,
  "maximumBytes" | "maximumDecodedBytes"
> & {
  /** Scalar fields to retain, or named attributes mapped to ordered lists of scalar fields. */
  readonly vertexProperties?:
    readonly string[] | Readonly<Record<string, readonly string[]>>;
  /** Remap source field names before resolving standard and requested attributes. */
  readonly propertyNames?: Readonly<Record<string, string>>;
};

type Scalar =
  | "int8"
  | "uint8"
  | "int16"
  | "uint16"
  | "int32"
  | "uint32"
  | "float32"
  | "float64";
const TYPES: Readonly<Record<string, Scalar>> = {
  char: "int8",
  uchar: "uint8",
  short: "int16",
  ushort: "uint16",
  int: "int32",
  uint: "uint32",
  float: "float32",
  double: "float64",
  int8: "int8",
  uint8: "uint8",
  int16: "int16",
  uint16: "uint16",
  int32: "int32",
  uint32: "uint32",
  float32: "float32",
  float64: "float64",
};
const BYTES = {
  int8: 1,
  uint8: 1,
  int16: 2,
  uint16: 2,
  int32: 4,
  uint32: 4,
  float32: 4,
  float64: 8,
};
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const INTEGER = /^[+-]?\d+$/;
const MAX_HEADER = 65536;
const MAX_FACE_CORNERS = 65536;

interface Property {
  name: string;
  type: Scalar;
  countType?: Scalar;
}
interface Element {
  name: string;
  count: number;
  properties: Property[];
}

/** Refuses malformed or oversized PLY content at the asset boundary. */
export function invalidPly(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "ply" },
  });
}

/** Resolves one standard PLY scalar spelling, including its explicit-width aliases. */
function plyType(name: string): Scalar {
  if (!Object.hasOwn(TYPES, name)) invalidPly("Unknown PLY scalar type.");
  return TYPES[name];
}

/** Reads the bounded ASCII header and retains the exact byte offset of the payload. */
export function plyHeader(
  bytes: Uint8Array,
  names?: ReadonlyMap<string, string>,
) {
  const header = bytes.subarray(0, MAX_HEADER);
  // Infer CR-only records from the magic line. Looking ahead after
  // end_header would mistake a leading 0x0a payload byte for part of CRLF.
  const terminator = header[3] === 13 && header[4] !== 10 ? 13 : 10;
  const elements: Element[] = [];
  let cursor = 0,
    format = "";
  let current: Element | undefined;
  while (cursor < header.length) {
    const end = header.indexOf(terminator, cursor);
    if (end < 0) break;
    const line = latin1(header.subarray(cursor, end)).trim();
    if (cursor === 0 && line !== "ply") invalidPly("Missing PLY identifier.");
    cursor = end + 1;
    const [key, ...args] = line.split(/\s+/);
    if (key === "ply" && end <= 4) continue;
    if (key === "comment" || key === "obj_info" || line === "") continue;
    if (key === "format") {
      if (
        format ||
        elements.length ||
        args.length !== 2 ||
        args[1] !== "1.0" ||
        !["ascii", "binary_little_endian", "binary_big_endian"].includes(
          args[0],
        )
      )
        invalidPly("Expected a single PLY 1.0 format declaration.");
      format = args[0];
    } else if (key === "element") {
      const count = Number(args[1]);
      if (
        !format ||
        args.length !== 2 ||
        !/^\d+$/.test(args[1]) ||
        !Number.isSafeInteger(count) ||
        elements.some((e) => e.name === args[0])
      )
        invalidPly("Invalid or duplicate PLY element declaration.");
      current = { name: args[0], count, properties: [] };
      elements.push(current);
    } else if (key === "property") {
      if (!current) invalidPly("PLY property without an element.");
      const list = args[0] === "list";
      if (args.length !== (list ? 4 : 2)) invalidPly("Malformed PLY property.");
      const type = plyType(args[list ? 2 : 0]),
        sourceName = args[list ? 3 : 1],
        name = names?.get(sourceName) ?? sourceName;
      const countType = list ? plyType(args[1]) : undefined;
      if (
        countType?.startsWith("float") ||
        current.properties.some((p) => p.name === name)
      )
        invalidPly("Invalid list count type or duplicate PLY property.");
      current.properties.push({ type, name, countType });
    } else if (key === "end_header" && args.length === 0) {
      if (
        !format ||
        elements.some((e) => e.count > 0 && e.properties.length === 0)
      )
        invalidPly("Incomplete PLY schema.");
      return { elements, format, cursor };
    } else invalidPly("Unknown PLY header record.");
  }
  return invalidPly("PLY header is unterminated or exceeds 64 KiB.");
}

/** Reads ASCII tokens or endian-aware binary scalars without tokenizing the whole file. */
export function plyReader(bytes: Uint8Array, format: string, start: number) {
  const binary = format !== "ascii",
    little = format === "binary_little_endian";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = start;
  const whitespace = (value: number): boolean =>
    value === 32 || (value >= 9 && value <= 13);
  return {
    read(type: Scalar): number {
      if (!binary) {
        while (cursor < bytes.length && whitespace(bytes[cursor])) cursor++;
        const begin = cursor;
        while (cursor < bytes.length && !whitespace(bytes[cursor])) cursor++;
        const length = cursor - begin;
        if (length < 1 || length > 128)
          invalidPly("Missing or oversized PLY numeric token.");
        const token = latin1(bytes.subarray(begin, cursor));
        const value = Number(token);
        const integer = !type.startsWith("float");
        if (
          !(integer ? INTEGER : DECIMAL).test(token) ||
          !Number.isFinite(value)
        )
          invalidPly("Malformed PLY numeric value.");
        if (integer) {
          const signed = type.startsWith("int"),
            range = 2 ** (BYTES[type] * 8 - (signed ? 1 : 0));
          if (value < (signed ? -range : 0) || value >= range)
            invalidPly("PLY integer is outside its declared width.");
        }
        return value;
      }
      const at = cursor;
      cursor += BYTES[type];
      if (cursor > bytes.length) invalidPly("Truncated binary PLY payload.");
      switch (type) {
        case "int8":
          return view.getInt8(at);
        case "uint8":
          return view.getUint8(at);
        case "int16":
          return view.getInt16(at, little);
        case "uint16":
          return view.getUint16(at, little);
        case "int32":
          return view.getInt32(at, little);
        case "uint32":
          return view.getUint32(at, little);
        case "float32":
          return view.getFloat32(at, little);
        case "float64":
          return view.getFloat64(at, little);
      }
    },
    /** Rejects trailing records after the declared counts are consumed. */
    finish(): void {
      if (!binary)
        while (cursor < bytes.length && whitespace(bytes[cursor])) cursor++;
      if (cursor !== bytes.length)
        invalidPly("Unexpected data after the PLY payload.");
    },
  };
}

/** Finds a scalar attribute tuple by common PLY property names. */
function tuple(
  element: Element,
  components: readonly string[][],
): number[] | undefined {
  const indices = components.map((names) => {
    for (const name of names) {
      const index = element.properties.findIndex(
        (p) => !p.countType && p.name === name,
      );
      if (index >= 0) return index;
    }
    return -1;
  });
  if (indices.every((i) => i < 0)) return undefined;
  if (indices.some((i) => i < 0))
    invalidPly("Incomplete PLY vertex or face attribute.");
  return indices;
}

const COLOR = [
  ["red", "diffuse_red", "r", "diffuse_r"],
  ["green", "diffuse_green", "g", "diffuse_g"],
  ["blue", "diffuse_blue", "b", "diffuse_b"],
];
const ALPHA = [["alpha", "a", "diffuse_alpha"]];

/** Converts and validates a component stored in a native float32 attribute. */
export function plyFloat(value: number): number {
  const f = Math.fround(value);
  if (!Number.isFinite(f))
    invalidPly("Non-finite PLY attribute or value outside float32 range.");
  return f;
}

/** Writes scalar attributes for one vertex or face, converting sRGB to linear RGBA when requested. */
function writeTuple(
  out: Float32Array,
  vertex: number,
  values: Float64Array,
  fields: number[],
  element: Element,
  color = false,
  alpha?: number,
): void {
  const width = color ? 4 : fields.length;
  for (let c = 0; c < width; c++) {
    const field = c === 3 && color ? alpha : fields[c];
    if (field === undefined) {
      out[vertex * width + c] = 1;
      continue;
    }
    let value = values[field];
    if (color) {
      const type = element.properties[field].type;
      const divisor = type.startsWith("float")
        ? 1
        : type === "uint16"
          ? 65535
          : 255;
      value /= divisor;
      if (!(value >= 0 && value <= 1))
        invalidPly("PLY color channel is outside its declared range.");
      if (c < 3) value = linearMeshChannel(value);
    }
    out[vertex * width + c] = plyFloat(value);
  }
}

/** Builds native arrays after preflighting the complete schema, face expansion and output sizes. */
function decodePly(
  bytes: Uint8Array,
  budget: number,
  requested: readonly (readonly [string, readonly string[]])[],
  grouped: boolean,
  names: ReadonlyMap<string, string>,
): PlyAsset {
  const { elements, format, cursor } = plyHeader(bytes, names);
  const vertices = elements.find((e) => e.name === "vertex");
  if (!vertices) invalidPly("PLY requires a vertex element.");
  const fields = requested.map(([name, components]) => {
    if (components.length === 0)
      invalidPly("A mapped PLY attribute requires at least one component.");
    const indices = components.map((component) => {
      const index = vertices.properties.findIndex(
        (p) => p.name === component && !p.countType,
      );
      if (index < 0)
        invalidPly("Missing scalar PLY vertex property: " + component);
      return index;
    });
    const type = vertices.properties[indices[0]].type;
    // All supported integer and float32 values are exactly representable as float64.
    const ArrayType = indices.every((i) => vertices.properties[i].type === type)
      ? scalarArrays[type]
      : Float64Array;
    return { name, indices, ArrayType };
  });
  const propertySizes = grouped
    ? Object.fromEntries(
        fields.map(({ name, indices }) => [name, indices.length]),
      )
    : undefined;
  const allocateProperties = (
    count: number,
  ): Record<string, PlyPropertyArray> =>
    Object.fromEntries(
      fields.map(({ name, indices, ArrayType }) => [
        name,
        new ArrayType(count * indices.length),
      ]),
    );
  const propertyBytes = fields.reduce(
    (total, field) =>
      total + field.ArrayType.BYTES_PER_ELEMENT * field.indices.length,
    0,
  );
  const faces = elements.find((e) => e.name === "face");
  const position = tuple(vertices, [
    ["x", "px", "posx"],
    ["y", "py", "posy"],
    ["z", "pz", "posz"],
  ]);
  if (!position) invalidPly("PLY vertices require x, y and z.");
  const normal = tuple(vertices, [
    ["nx", "normalx"],
    ["ny", "normaly"],
    ["nz", "normalz"],
  ]);
  const uv = tuple(vertices, [
    ["s", "u", "texture_u", "tx"],
    ["t", "v", "texture_v", "ty"],
  ]);
  const color = tuple(vertices, COLOR),
    alpha = tuple(vertices, ALPHA)?.[0];
  const faceColor = faces && tuple(faces, COLOR),
    faceAlpha = faces && tuple(faces, ALPHA)?.[0];
  const indexProp = faces?.properties.find(
    (p) => p.name === "vertex_indices" || p.name === "vertex_index",
  );
  const materialField =
    faces?.properties.findIndex((field) => field.name === "material_index") ??
    -1;
  if (materialField >= 0) {
    const property = faces!.properties[materialField];
    if (property.countType || property.type.startsWith("float"))
      invalidPly("PLY material_index must be an integer scalar.");
  }
  const faceUvProp = faces?.properties.find((p) => p.name === "texcoord");
  if (
    faces &&
    faces.count &&
    (!indexProp?.countType || indexProp.type.startsWith("float"))
  )
    invalidPly("PLY faces require an integer vertex-index list.");
  if (faceUvProp && !faceUvProp.countType)
    invalidPly("Face texture coordinates must be a PLY list.");
  const expand = Boolean(faces?.count && (faceColor || faceUvProp));
  const Index = vertices.count <= 65536 ? Uint16Array : Uint32Array;
  const vertexWidth = 3 + (normal ? 3 : 0) + (uv ? 2 : 0) + (color ? 4 : 0);
  const outputWidth =
    3 +
    (normal ? 3 : 0) +
    (uv || faceUvProp ? 2 : 0) +
    (color || faceColor ? 4 : 0);
  const maxProperties = Math.max(
    ...elements.map((element) => element.properties.length),
  );
  const baseBytes =
    vertices.count * (4 * vertexWidth + propertyBytes) +
    maxProperties * Float64Array.BYTES_PER_ELEMENT;
  const bytesPerCorner =
    Index.BYTES_PER_ELEMENT + (expand ? 4 * outputWidth + propertyBytes : 0);
  if (baseBytes > budget)
    invalidPly("PLY vertex streams exceed maximumDecodedBytes.");
  const values = new Float64Array(maxProperties);
  let corners = 0;
  const binary = format !== "ascii";
  const little = format === "binary_little_endian";
  const view = binary
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : undefined;

  function readBinaryScalar(at: number, type: Scalar): number {
    switch (type) {
      case "int8":
        return view!.getInt8(at);
      case "uint8":
        return view!.getUint8(at);
      case "int16":
        return view!.getInt16(at, little);
      case "uint16":
        return view!.getUint16(at, little);
      case "int32":
        return view!.getInt32(at, little);
      case "uint32":
        return view!.getUint32(at, little);
      case "float32":
        return view!.getFloat32(at, little);
      case "float64":
        return view!.getFloat64(at, little);
    }
  }

  /** Fast binary scan over fixed-stride vertices and simple face-index elements. */
  function scanBinary(write: boolean): void {
    let at = cursor;
    let out = 0;
    const len = bytes.length;
    const vertexCount = vertices!.count;

    for (const element of elements) {
      const props = element.properties;
      const propCount = props.length;
      let hasList = false;
      let rowBytes = 0;
      for (let p = 0; p < propCount; p++) {
        if (props[p].countType) {
          hasList = true;
          break;
        }
        rowBytes += BYTES[props[p].type];
      }

      // Fixed-size element without lists: O(1) skip in pass 1, direct typed/DataView read in pass 2.
      if (!hasList) {
        const span = element.count * rowBytes;
        if (at + span > len) invalidPly("Truncated binary PLY payload.");
        if (!write || element !== vertices) {
          at += span;
          continue;
        }
        // Precompute byte offsets of each vertex property.
        const offsets = new Int32Array(propCount);
        let off = 0;
        for (let p = 0; p < propCount; p++) {
          offsets[p] = off;
          off += BYTES[props[p].type];
        }
        const pos = position!;
        const p0Off = offsets[pos[0]],
          p1Off = offsets[pos[1]],
          p2Off = offsets[pos[2]];
        const p0Type = props[pos[0]].type,
          p1Type = props[pos[1]].type,
          p2Type = props[pos[2]].type;
        const posAllFloat =
          p0Type === "float32" && p1Type === "float32" && p2Type === "float32";
        const normAllFloat =
          normal !== undefined &&
          props[normal[0]].type === "float32" &&
          props[normal[1]].type === "float32" &&
          props[normal[2]].type === "float32";
        const uvAllFloat =
          uv !== undefined &&
          props[uv[0]].type === "float32" &&
          props[uv[1]].type === "float32";

        if (
          posAllFloat &&
          (!normal || normAllFloat) &&
          (!uv || uvAllFloat) &&
          !color &&
          fields.length === 0
        ) {
          const outPos = source.positions;
          const outNorm = source.normals;
          const outUv = source.uvs;
          const n0Off = normal ? offsets[normal[0]] : 0;
          const n1Off = normal ? offsets[normal[1]] : 0;
          const n2Off = normal ? offsets[normal[2]] : 0;
          const u0Off = uv ? offsets[uv[0]] : 0;
          const u1Off = uv ? offsets[uv[1]] : 0;
          let acc = 0;
          let rowAt = at;
          for (let row = 0; row < vertexCount; row++, rowAt += rowBytes) {
            const x = view!.getFloat32(rowAt + p0Off, little);
            const y = view!.getFloat32(rowAt + p1Off, little);
            const z = view!.getFloat32(rowAt + p2Off, little);
            const pDst = row * 3;
            outPos[pDst] = x;
            outPos[pDst + 1] = y;
            outPos[pDst + 2] = z;
            acc += x + y + z;
            if (outNorm) {
              const nx = view!.getFloat32(rowAt + n0Off, little);
              const ny = view!.getFloat32(rowAt + n1Off, little);
              const nz = view!.getFloat32(rowAt + n2Off, little);
              outNorm[pDst] = nx;
              outNorm[pDst + 1] = ny;
              outNorm[pDst + 2] = nz;
              acc += nx + ny + nz;
            }
            if (outUv) {
              const u = view!.getFloat32(rowAt + u0Off, little);
              const v = view!.getFloat32(rowAt + u1Off, little);
              const uDst = row * 2;
              outUv[uDst] = u;
              outUv[uDst + 1] = v;
              acc += u + v;
            }
          }
          if (!Number.isFinite(acc))
            invalidPly(
              "Non-finite PLY attribute or value outside float32 range.",
            );
          at += span;
          continue;
        }

        // General fixed-size binary vertex loop.
        let rowAt = at;
        for (let row = 0; row < vertexCount; row++, rowAt += rowBytes) {
          for (let p = 0; p < propCount; p++) {
            values[p] = readBinaryScalar(rowAt + offsets[p], props[p].type);
          }
          for (const { name, indices: components } of fields) {
            const stream = sourceProperties[name];
            for (let c = 0; c < components.length; c++) {
              const offset = row * components.length + c;
              stream[offset] = values[components[c]];
              if (!Number.isFinite(stream[offset]))
                invalidPly("Nonfinite custom PLY vertex property.");
            }
          }
          writeTuple(source.positions, row, values, pos, element);
          if (normal && source.normals)
            writeTuple(source.normals, row, values, normal, element);
          if (uv && source.uvs)
            writeTuple(source.uvs, row, values, uv, element);
          if (color && source.colors)
            writeTuple(source.colors, row, values, color, element, true, alpha);
        }
        at += span;
        continue;
      }

      // Fast path for the common binary face element containing only vertex_indices.
      if (
        element === faces &&
        propCount === 1 &&
        props[0] === indexProp &&
        materialField < 0 &&
        !faceUvProp &&
        !faceColor
      ) {
        const countType = indexProp.countType!;
        const countBytes = BYTES[countType];
        const idxType = indexProp.type;
        const idxBytes = BYTES[idxType];
        const faceCount = element.count;
        if (!write) {
          for (let row = 0; row < faceCount; row++) {
            if (at + countBytes > len)
              invalidPly("Truncated binary PLY payload.");
            const count =
              countType === "uint8"
                ? bytes[at]
                : readBinaryScalar(at, countType);
            at += countBytes;
            if (count < 3 || count > MAX_FACE_CORNERS)
              invalidPly("PLY face cardinality is outside 3..65536.");
            const listBytes = count * idxBytes;
            if (at + listBytes > len)
              invalidPly("Truncated binary PLY payload.");
            corners += 3 * (count - 2);
            if (baseBytes + corners * bytesPerCorner > budget)
              invalidPly("PLY triangulation exceeds maximumDecodedBytes.");
            if (idxType === "int32") {
              for (let j = 0; j < count; j++, at += 4) {
                const index = view!.getInt32(at, little);
                if (index < 0 || index >= vertexCount)
                  invalidPly("PLY face index is out of range.");
              }
            } else if (idxType === "uint32") {
              for (let j = 0; j < count; j++, at += 4) {
                const index = view!.getUint32(at, little);
                if (index >= vertexCount)
                  invalidPly("PLY face index is out of range.");
              }
            } else {
              for (let j = 0; j < count; j++, at += idxBytes) {
                const index = readBinaryScalar(at, idxType);
                if (index < 0 || index >= vertexCount)
                  invalidPly("PLY face index is out of range.");
              }
            }
          }
        } else {
          const outIdx = indices!;
          for (let row = 0; row < faceCount; row++) {
            const count =
              countType === "uint8"
                ? bytes[at]
                : readBinaryScalar(at, countType);
            at += countBytes;
            if (count === 3 && idxType === "int32") {
              outIdx[out] = view!.getInt32(at, little);
              outIdx[out + 1] = view!.getInt32(at + 4, little);
              outIdx[out + 2] = view!.getInt32(at + 8, little);
              out += 3;
              at += 12;
            } else if (count === 3 && idxType === "uint32") {
              outIdx[out] = view!.getUint32(at, little);
              outIdx[out + 1] = view!.getUint32(at + 4, little);
              outIdx[out + 2] = view!.getUint32(at + 8, little);
              out += 3;
              at += 12;
            } else {
              let first = 0,
                previous = 0;
              for (let j = 0; j < count; j++, at += idxBytes) {
                const index = readBinaryScalar(at, idxType);
                if (j === 0) first = index;
                if (j >= 2) {
                  outIdx[out++] = first;
                  outIdx[out++] = previous;
                  outIdx[out++] = index;
                }
                previous = index;
              }
            }
          }
        }
        continue;
      }

      // General binary element with list properties.
      for (let row = 0; row < element.count; row++) {
        let faceSize = 0,
          uvCount = 0;
        const firstOut = out;
        for (let p = 0; p < propCount; p++) {
          const property = props[p];
          if (!property.countType) {
            const size = BYTES[property.type];
            if (at + size > len) invalidPly("Truncated binary PLY payload.");
            values[p] = readBinaryScalar(at, property.type);
            at += size;
            continue;
          }
          const cSize = BYTES[property.countType];
          if (at + cSize > len) invalidPly("Truncated binary PLY payload.");
          const count = readBinaryScalar(at, property.countType);
          at += cSize;
          if (count < 0 || count > len) invalidPly("Invalid PLY list length.");
          const itemSize = BYTES[property.type];
          if (at + count * itemSize > len)
            invalidPly("Truncated binary PLY payload.");
          if (property === indexProp) {
            if (count < 3 || count > MAX_FACE_CORNERS)
              invalidPly("PLY face cardinality is outside 3..65536.");
            faceSize = count;
            if (!write) {
              corners += 3 * (count - 2);
              if (
                baseBytes +
                  corners * bytesPerCorner +
                  (materialField >= 0 ? (corners / 3) * 4 : 0) >
                budget
              )
                invalidPly("PLY triangulation exceeds maximumDecodedBytes.");
            }
            let first = 0,
              previous = 0;
            for (let j = 0; j < count; j++, at += itemSize) {
              const index = readBinaryScalar(at, property.type);
              if (index < 0 || index >= vertexCount)
                invalidPly("PLY face index is out of range.");
              if (j === 0) first = index;
              if (j >= 2 && write) {
                indices![out++] = first;
                indices![out++] = previous;
                indices![out++] = index;
              }
              previous = index;
            }
          } else if (property === faceUvProp) {
            if (count > 2 * MAX_FACE_CORNERS)
              invalidPly("Oversized PLY face texcoord list.");
            uvCount = count;
            if (count % 2) invalidPly("PLY face needs a UV pair per corner.");
            let firstU = 0,
              firstV = 0,
              previousU = 0,
              previousV = 0;
            for (let j = 0; j < count; j += 2, at += itemSize * 2) {
              const u = plyFloat(readBinaryScalar(at, property.type));
              const v = plyFloat(
                readBinaryScalar(at + itemSize, property.type),
              );
              if (j === 0) {
                firstU = u;
                firstV = v;
              }
              if (j >= 4 && write && result?.uvs) {
                const offset = firstOut * 2 + (j - 4) * 3;
                result.uvs[offset] = firstU;
                result.uvs[offset + 1] = firstV;
                result.uvs[offset + 2] = previousU;
                result.uvs[offset + 3] = previousV;
                result.uvs[offset + 4] = u;
                result.uvs[offset + 5] = v;
              }
              previousU = u;
              previousV = v;
            }
          } else {
            at += count * itemSize;
          }
        }
        if (element === faces && faceUvProp && uvCount !== 2 * faceSize)
          invalidPly("PLY face needs a UV pair per corner.");
        if (element === faces && materialField >= 0) {
          const slot = values[materialField];
          if (slot < 0) invalidPly("PLY material_index must be nonnegative.");
          if (write) materialIndices!.fill(slot, firstOut / 3, out / 3);
        }
        if (!write) continue;
        if (element === vertices) {
          for (const { name, indices: components } of fields) {
            const stream = sourceProperties[name];
            for (let c = 0; c < components.length; c++) {
              const offset = row * components.length + c;
              stream[offset] = values[components[c]];
              if (!Number.isFinite(stream[offset]))
                invalidPly("Nonfinite custom PLY vertex property.");
            }
          }
          writeTuple(source.positions, row, values, position!, element);
          if (normal && source.normals)
            writeTuple(source.normals, row, values, normal, element);
          if (uv && source.uvs)
            writeTuple(source.uvs, row, values, uv, element);
          if (color && source.colors)
            writeTuple(source.colors, row, values, color, element, true, alpha);
        } else if (element === faces && expand) {
          for (let i = firstOut; i < out; i++) {
            if (faceColor && result.colors)
              writeTuple(
                result.colors,
                i,
                values,
                faceColor,
                element,
                true,
                faceAlpha,
              );
          }
        }
      }
    }
    if (at !== len) invalidPly("Unexpected data after the PLY payload.");
  }

  /** Walks declared records twice, counting triangle corners before allocating, then writing streams. */
  function scan(write: boolean): void {
    if (binary) {
      scanBinary(write);
      return;
    }
    const reader = plyReader(bytes, format, cursor);
    let out = 0;
    for (const element of elements) {
      for (let row = 0; row < element.count; row++) {
        let faceSize = 0,
          uvCount = 0;
        const firstOut = out;
        for (let p = 0; p < element.properties.length; p++) {
          const property = element.properties[p];
          if (!property.countType) {
            values[p] = reader.read(property.type);
            continue;
          }
          const count = reader.read(property.countType);
          if (count < 0 || count > bytes.length)
            invalidPly("Invalid PLY list length.");
          if (property === indexProp) {
            if (count < 3 || count > MAX_FACE_CORNERS)
              invalidPly("PLY face cardinality is outside 3..65536.");
            faceSize = count;
            if (!write) {
              corners += 3 * (count - 2);
              if (
                baseBytes +
                  corners * bytesPerCorner +
                  (materialField >= 0 ? (corners / 3) * 4 : 0) >
                budget
              )
                invalidPly("PLY triangulation exceeds maximumDecodedBytes.");
            }
            let first = 0,
              previous = 0;
            for (let j = 0; j < count; j++) {
              const index = reader.read(property.type);
              if (index < 0 || index >= vertices!.count)
                invalidPly("PLY face index is out of range.");
              if (j === 0) first = index;
              if (j >= 2 && write) {
                indices![out++] = first;
                indices![out++] = previous;
                indices![out++] = index;
              }
              previous = index;
            }
          } else if (property === faceUvProp) {
            if (count > 2 * MAX_FACE_CORNERS)
              invalidPly("Oversized PLY face texcoord list.");
            uvCount = count;
            if (count % 2) invalidPly("PLY face needs a UV pair per corner.");
            let firstU = 0,
              firstV = 0,
              previousU = 0,
              previousV = 0;
            for (let j = 0; j < count; j += 2) {
              const u = plyFloat(reader.read(property.type));
              const v = plyFloat(reader.read(property.type));
              if (j === 0) {
                firstU = u;
                firstV = v;
              }
              if (j >= 4 && write && result?.uvs) {
                const offset = firstOut * 2 + (j - 4) * 3;
                result.uvs[offset] = firstU;
                result.uvs[offset + 1] = firstV;
                result.uvs[offset + 2] = previousU;
                result.uvs[offset + 3] = previousV;
                result.uvs[offset + 4] = u;
                result.uvs[offset + 5] = v;
              }
              previousU = u;
              previousV = v;
            }
          } else {
            for (let j = 0; j < count; j++) reader.read(property.type);
          }
        }
        if (element === faces && faceUvProp && uvCount !== 2 * faceSize)
          invalidPly("PLY face needs a UV pair per corner.");
        if (element === faces && materialField >= 0) {
          const slot = values[materialField];
          if (slot < 0) invalidPly("PLY material_index must be nonnegative.");
          if (write) materialIndices!.fill(slot, firstOut / 3, out / 3);
        }
        if (!write) continue;
        if (element === vertices) {
          for (const { name, indices: components } of fields) {
            const stream = sourceProperties[name];
            for (let c = 0; c < components.length; c++) {
              const offset = row * components.length + c;
              stream[offset] = values[components[c]];
              if (!Number.isFinite(stream[offset]))
                invalidPly("Nonfinite custom PLY vertex property.");
            }
          }
          writeTuple(source.positions, row, values, position!, element);
          if (normal && source.normals)
            writeTuple(source.normals, row, values, normal, element);
          if (uv && source.uvs)
            writeTuple(source.uvs, row, values, uv, element);
          if (color && source.colors)
            writeTuple(source.colors, row, values, color, element, true, alpha);
        } else if (element === faces && expand) {
          for (let i = firstOut; i < out; i++) {
            if (faceColor && result.colors)
              writeTuple(
                result.colors,
                i,
                values,
                faceColor,
                element,
                true,
                faceAlpha,
              );
          }
        }
      }
    }
    reader.finish();
  }

  scan(false);
  const materialIndices =
    materialField >= 0 ? new Uint32Array(corners / 3) : undefined;
  const mode = corners ? "triangles" : "points";
  const sourceProperties = allocateProperties(vertices.count);
  const resultProperties = expand
    ? allocateProperties(corners)
    : sourceProperties;
  const source: PlyAsset = {
    ...(fields.length
      ? {
          properties: sourceProperties,
          ...(propertySizes && { propertySizes }),
        }
      : {}),
    mode,
    positions: new Float32Array(vertices.count * 3),
    normals: normal ? new Float32Array(vertices.count * 3) : undefined,
    uvs: uv ? new Float32Array(vertices.count * 2) : undefined,
    colors: color ? new Float32Array(vertices.count * 4) : undefined,
  };
  const indices = corners ? new Index(corners) : undefined;
  const result: PlyAsset = expand
    ? {
        mode,
        ...(materialIndices && { materialIndices }),
        ...(fields.length
          ? {
              properties: resultProperties,
              ...(propertySizes && { propertySizes }),
            }
          : {}),
        positions: new Float32Array(corners * 3),
        normals: normal ? new Float32Array(corners * 3) : undefined,
        uvs: uv || faceUvProp ? new Float32Array(corners * 2) : undefined,
        colors: color || faceColor ? new Float32Array(corners * 4) : undefined,
      }
    : { ...source, indices, ...(materialIndices && { materialIndices }) };
  scan(true);
  if (expand && indices) {
    for (let i = 0; i < corners; i++) {
      const j = indices[i];
      for (const { name, indices: components } of fields)
        for (let c = 0; c < components.length; c++)
          resultProperties[name][i * components.length + c] =
            sourceProperties[name][j * components.length + c];
      for (let c = 0; c < 3; c++) {
        result.positions[i * 3 + c] = source.positions[j * 3 + c];
        if (result.normals && source.normals)
          result.normals[i * 3 + c] = source.normals[j * 3 + c];
      }
      if (!faceUvProp && result.uvs && source.uvs)
        for (let c = 0; c < 2; c++)
          result.uvs[i * 2 + c] = source.uvs[j * 2 + c];
      if (!faceColor && result.colors && source.colors)
        for (let c = 0; c < 4; c++)
          result.colors[i * 4 + c] = source.colors[j * 4 + c];
    }
  }
  return result;
}

/** Loads ASCII or binary (little- or big-endian) PLY meshes and point clouds. */
export function createPlyLoader(
  options: PlyLoaderOptions = {},
): AssetLoader<PlyAsset> & {
  /** Decodes an in-memory PLY byte stream with the same field mappings and limits as managed requests. */
  parse(bytes: Uint8Array): PlyAsset;
} {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "PLY",
  );
  const names = new Map(Object.entries(options.propertyNames ?? {}));
  const selection = options.vertexProperties ?? [];
  const grouped = !Array.isArray(selection);
  const requested: [string, readonly string[]][] = grouped
    ? Object.entries(
        selection as Readonly<Record<string, readonly string[]>>,
      ).map(([name, components]) => [name, [...components]])
    : [...new Set(selection as readonly string[])].map((name) => [
        name,
        [name],
      ]);
  function parse(bytes: Uint8Array): PlyAsset {
    if (bytes.byteLength > maximumBytes)
      invalidPly("PLY exceeds maximumBytes.");
    return decodePly(bytes, maximumDecodedBytes, requested, grouped, names);
  }
  return {
    name: "ply",
    parse,
    async load(response) {
      const bytes = new Uint8Array(
        await readBoundedBytes(response, maximumBytes, () =>
          invalidPly("PLY exceeds maximumBytes."),
        ),
      );

      return parse(bytes);
    },
  };
}
