import { readBoundedBytes } from "./bounded-body.js";
import { latin1 } from "./latin1.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  invalidVtk,
  VtkBudget,
  vtkCount,
  vtkFloat,
  vtkSurface,
  type VtkAsset,
  type VtkPiece,
} from "./vtk-data.js";
import { vtkGrid } from "./vtk-grid.js";
import { readVtp, readVtpSync, readVtkXmlInput } from "./vtk-xml.js";

export type { VtkAsset, VtkPrimitive } from "./vtk-data.js";
/** Limits for encoded VTK files and cumulative decoded arrays. */
export type VtkLoaderOptions = MeshLoaderOptions;

/** Reads classic ASCII and big-endian binary legacy POLYDATA using the same section grammar. */
function readLegacy(bytes: Uint8Array, budget: VtkBudget): VtkAsset {
  let cursor = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const space = (b: number) => b === 32 || (b >= 9 && b <= 13);
  function skip(): void {
    while (cursor < bytes.length && space(bytes[cursor])) cursor++;
  }
  function line(): string {
    const start = cursor;
    while (cursor < bytes.length && bytes[cursor] !== 10) {
      if (cursor - start >= 4096)
        invalidVtk("Oversized VTK header or section line.");
      cursor++;
    }
    const result = latin1(bytes.subarray(start, cursor)).trim();
    if (cursor < bytes.length) cursor++;
    return result;
  }
  const version = /^# vtk DataFile Version (\d+)\.(\d+)$/i.exec(line());
  if (!version) invalidVtk("Invalid legacy VTK header.");
  line();
  const encoding = line();
  if (encoding !== "ASCII" && encoding !== "BINARY")
    invalidVtk("Invalid VTK encoding.");
  const dataset = line().replace(/\s+/g, " "),
    grid = dataset === "DATASET UNSTRUCTURED_GRID";
  if (!grid && dataset !== "DATASET POLYDATA")
    invalidVtk("Unsupported VTK dataset.");
  const binary = encoding === "BINARY";
  function scalar(type: string): number {
    if (!binary) {
      skip();
      const start = cursor;
      while (cursor < bytes.length && !space(bytes[cursor])) cursor++;
      if (cursor === start || cursor - start > 128)
        invalidVtk("Missing or oversized VTK scalar.");
      const token = latin1(bytes.subarray(start, cursor));
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token))
        invalidVtk("Invalid VTK numeric value.");
      return Number(token);
    }
    const width = type === "double" ? 8 : type === "uchar" ? 1 : 4;
    const start = cursor;
    cursor += width;
    if (cursor > bytes.length) invalidVtk("Truncated VTK binary payload.");
    if (type === "int") return view.getInt32(start, false);
    if (type === "uchar") return bytes[start];
    return type === "double"
      ? view.getFloat64(start, false)
      : view.getFloat32(start, false);
  }
  // Discard non-geometry arrays according to their declared scalar width. Binary
  // metadata can contain newline bytes, so it cannot be skipped line by line.
  function discard(count: number, type: string): void {
    const widths: Readonly<Record<string, number>> = {
      char: 1,
      unsigned_char: 1,
      short: 2,
      unsigned_short: 2,
      int: 4,
      unsigned_int: 4,
      float: 4,
      double: 8,
      long_long: 8,
      unsigned_long_long: 8,
    };
    if (
      !Object.hasOwn(widths, type) ||
      !Number.isSafeInteger(count) ||
      count < 0
    )
      invalidVtk("Unsupported legacy VTK metadata type or count.");
    if (binary) {
      const length = count * widths[type];
      if (length > bytes.length - cursor) invalidVtk("Truncated VTK metadata.");
      cursor += length;
    } else for (let i = 0; i < count; i++) scalar(type);
  }
  function numbers(count: number, type: string): Float32Array {
    if (type !== "float" && type !== "double")
      invalidVtk("Unsupported VTK geometry scalar type.");
    budget.reserve(4 * count);
    const data = new Float32Array(count);
    for (let i = 0; i < count; i++) data[i] = vtkFloat(scalar(type));
    return data;
  }
  function index(): number {
    const n = scalar("int");
    if (!Number.isInteger(n) || n < 0 || n > 0x7fffffff)
      invalidVtk("Invalid VTK connectivity integer.");
    return n;
  }
  const piece: VtkPiece = { positions: new Float32Array(0), cells: [] };
  let gridCells:
      { connectivity: Uint32Array; offsets: Uint32Array } | undefined,
    gridTypes: Uint32Array | undefined;
  let hasPoints = false,
    cellCount = 0,
    attributeCount = 0,
    association = "";
  for (skip(); cursor < bytes.length; skip()) {
    const [key, a, b, c] = line().split(/\s+/);
    if (key === "METADATA") {
      // Legacy array information is text in both file encodings and ends at an empty line.
      while (cursor < bytes.length && line() !== "") {}
    } else if (key === "POINTS") {
      if (hasPoints) invalidVtk("Duplicate VTK POINTS section.");
      hasPoints = true;
      piece.positions = numbers(vtkCount(a) * 3, b);
    } else if (
      grid
        ? key === "CELLS"
        : ["POLYGONS", "TRIANGLE_STRIPS", "VERTICES", "LINES"].includes(key)
    ) {
      const count = vtkCount(a),
        size = vtkCount(b);
      if (gridCells) invalidVtk("Duplicate VTK grid cells.");
      if (
        grid &&
        (Number(version[1]) > 5 ||
          (Number(version[1]) === 5 && Number(version[2]) >= 1))
      ) {
        if (!count) invalidVtk("Missing VTK initial cell offset.");
        function integerArray(name: string, n: number) {
          skip();
          const [label, kind] = line().split(/\s+/);
          if (
            label !== name ||
            !["vtktypeint32", "vtktypeint64"].includes(kind)
          )
            invalidVtk("Invalid VTK cell array declaration.");
          budget.reserve(n * 4);
          const out = new Uint32Array(n);
          for (let i = 0; i < n; i++) {
            let value: number;
            if (binary && kind === "vtktypeint64") {
              if (cursor + 8 > bytes.length)
                invalidVtk("Truncated VTK 64-bit index.");
              value = Number(view.getBigInt64(cursor, false));
              cursor += 8;
            } else value = index();
            if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff)
              invalidVtk("Invalid VTK grid index.");
            out[i] = value;
          }
          return out;
        }
        const offsets = integerArray("OFFSETS", count),
          connectivity = integerArray("CONNECTIVITY", size);
        if (offsets[0] !== 0)
          invalidVtk("VTK cell offsets must start at zero.");
        gridCells = { connectivity, offsets: offsets.subarray(1) };
        cellCount = count - 1;
        continue;
      }
      if (size < count) invalidVtk("Invalid VTK connectivity size.");
      budget.reserve(4 * size);
      const connectivity = new Uint32Array(size - count),
        offsets = new Uint32Array(count);
      let at = 0;
      for (let i = 0; i < count; i++) {
        const length = index();
        if (length > connectivity.length - at)
          invalidVtk("VTK cell exceeds connectivity size.");
        for (let j = 0; j < length; j++) connectivity[at++] = index();
        offsets[i] = at;
      }
      if (at !== connectivity.length)
        invalidVtk("VTK connectivity count mismatch.");
      if (grid) gridCells = { connectivity, offsets };
      else if (key === "POLYGONS" || key === "TRIANGLE_STRIPS")
        piece.cells.push({
          strips: key === "TRIANGLE_STRIPS",
          connectivity,
          offsets,
          firstCell: cellCount,
        });
      cellCount += count;
    } else if (grid && key === "CELL_TYPES") {
      const n = vtkCount(a);
      if (gridTypes) invalidVtk("Duplicate VTK CELL_TYPES.");
      budget.reserve(4 * n);
      gridTypes = new Uint32Array(n);
      for (let i = 0; i < n; i++) gridTypes[i] = index();
    } else if (key === "POINT_DATA" || key === "CELL_DATA") {
      association = key;
      attributeCount = vtkCount(a);
      if (
        attributeCount !==
        (key === "POINT_DATA" ? piece.positions.length / 3 : cellCount)
      )
        invalidVtk("VTK attribute count mismatch.");
    } else if (
      key === "NORMALS" ||
      key === "TEXTURE_COORDINATES" ||
      key === "COLOR_SCALARS"
    ) {
      if (!association)
        invalidVtk("VTK attributes need POINT_DATA or CELL_DATA.");
      if (key === "NORMALS") {
        const normals = numbers(3 * attributeCount, b);
        if (association === "CELL_DATA") piece.cellNormals = normals;
        else piece.normals = normals;
      } else if (key === "TEXTURE_COORDINATES") {
        if (b !== "2" || association !== "POINT_DATA")
          invalidVtk("Expected 2D VTK point texture coordinates.");
        piece.uvs = numbers(2 * attributeCount, c);
      } else {
        const width = vtkCount(b);
        if (width !== 3 && width !== 4)
          invalidVtk("Expected RGB or RGBA VTK colors.");
        budget.reserve(attributeCount * 16);
        const colors = new Float32Array(attributeCount * 4);
        for (let i = 0; i < attributeCount; i++)
          for (let k = 0; k < 4; k++) {
            const channel =
              k >= width
                ? 1
                : scalar(binary ? "uchar" : "float") / (binary ? 255 : 1);
            if (!(channel >= 0 && channel <= 1))
              invalidVtk("VTK color outside the unit range.");
            colors[4 * i + k] = k === 3 ? channel : linearMeshChannel(channel);
          }
        if (association === "CELL_DATA") piece.cellColors = colors;
        else piece.colors = colors;
      }
    } else if (key === "SCALARS") {
      if (!association || !/^LOOKUP_TABLE\s+\S+$/.test(line()))
        invalidVtk("Invalid VTK scalar table.");
      discard(attributeCount * vtkCount(c ?? "1"), b);
    } else if (key === "VECTORS" || key === "TENSORS") {
      if (!association) invalidVtk("VTK metadata requires a data association.");
      discard(attributeCount * (key === "VECTORS" ? 3 : 9), b);
    } else if (key === "FIELD") {
      const arrays = vtkCount(b);
      for (let i = 0; i < arrays; i++) {
        skip();
        const [, components, tuples, type] = line().split(/\s+/);
        discard(vtkCount(components) * vtkCount(tuples), type);
      }
    } else invalidVtk("Unsupported legacy VTK section: " + key);
  }
  if (!hasPoints) invalidVtk("Missing VTK POINTS section.");
  // Attribute sections are sized by the counts known when they are read, and
  // points or cells may be declared after them.
  const pointCount = piece.positions.length / 3;
  for (const [stream, width, count] of [
    [piece.normals, 3, pointCount],
    [piece.uvs, 2, pointCount],
    [piece.colors, 4, pointCount],
    [piece.cellNormals, 3, cellCount],
    [piece.cellColors, 4, cellCount],
  ] as const)
    if (stream && stream.length !== width * count)
      invalidVtk("VTK attribute count mismatch.");
  if (grid) {
    if (!gridCells || !gridTypes)
      invalidVtk("Incomplete VTK unstructured grid.");
    return vtkGrid(
      piece,
      gridCells.connectivity,
      gridCells.offsets,
      gridTypes,
      budget,
    );
  }
  return vtkSurface(piece, budget);
}

/** Loads legacy and XML PolyData or UnstructuredGrid into native geometry primitives. */
export function createVtkLoader(
  options: VtkLoaderOptions = {},
): AssetLoader<VtkAsset> & {
  /** Parses bytes already in memory using the configured file and decoded limits. */
  parse(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<VtkAsset>;
  /** Parse in memory, charging temporary zlib output to the decoded limit. */
  parseSync(data: ArrayBuffer | Uint8Array<ArrayBuffer>): VtkAsset;
} {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "VTK",
  );
  type Input = ArrayBuffer | Uint8Array<ArrayBuffer>;
  function decodeFile<T>(
    data: Input,
    xml: (text: string, budget: VtkBudget, raw?: Uint8Array<ArrayBuffer>) => T,
  ): VtkAsset | T {
    if (data.byteLength > maximumBytes)
      invalidVtk("VTK file exceeds maximumBytes.");
    const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
    const budget = new VtkBudget(maximumDecodedBytes);
    if (bytes[0] === 35) return readLegacy(bytes, budget);
    if (!decode) invalidVtk("VTP requires a text decoder.");
    const { text, raw } = readVtkXmlInput(bytes, decode);
    return xml(text, budget, raw);
  }
  async function parse(data: Input): Promise<VtkAsset> {
    return decodeFile(data, readVtp);
  }
  return {
    name: "vtk",
    parseSync(data) {
      return decodeFile(data, readVtpSync);
    },
    parse,
    async load(response) {
      return parse(
        await readBoundedBytes(response, maximumBytes, () =>
          invalidVtk("VTK file exceeds maximumBytes."),
        ),
      );
    },
  };
}
