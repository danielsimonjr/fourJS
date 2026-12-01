import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import { createGzipLoader } from "./gzip.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

const formats = [
  [Int8Array, "signed char,int8,int8_t,char"],
  [Uint8Array, "uchar,unsigned char,uint8,uint8_t"],
  [Int16Array, "short,short int,signed short,signed short int,int16,int16_t"],
  [Uint16Array, "ushort,unsigned short,unsigned short int,uint16,uint16_t"],
  [Int32Array, "int,signed int,int32,int32_t"],
  [Uint32Array, "uint,unsigned int,uint32,uint32_t"],
  [Float32Array, "float"],
  [Float64Array, "double"],
] as const;
/** Typed voxel storage selected from the NRRD header scalar format.
 * @inline
 */
type Scalars = InstanceType<(typeof formats)[number][0]>;

/** Scalar voxels in file-axis order, plus their physical space and affine coordinate axes. */
export interface NrrdVolume {
  readonly sizes: readonly [sizeI: number, sizeJ: number, sizeK: number];
  readonly data: Scalars;
  readonly origin: readonly [x: number, y: number, z: number];
  /** Physical displacement for one voxel step along each of the three file axes. */
  readonly directions: readonly [
    i: readonly [x: number, y: number, z: number],
    j: readonly [x: number, y: number, z: number],
    k: readonly [x: number, y: number, z: number],
  ];
  readonly space?: string;
  /** Normalized header field names and their original textual values, including axis labels and units. */
  readonly header?: ReadonlyMap<string, string>;
  /** Case-sensitive application key/value pairs declared with the NRRD := delimiter. */
  readonly metadata?: ReadonlyMap<string, string>;
  /** Use the authored file axes to display segmentation labels. */
  readonly segmentation?: boolean;
  /** Finite scalar range used for automatic intensity windowing. */
  readonly displayWindow?: readonly [number, number];
}

/** Reject malformed volume metadata before allocating voxel storage. */
function invalid(reason: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", "Invalid NRRD: " + reason);
}

function triple(values: number[]): NrrdVolume["origin"] {
  if (values.length !== 3 || !values.every(Number.isFinite))
    invalid("expected three finite coordinates.");
  return [values[0], values[1], values[2]];
}
function vector(value: string): NrrdVolume["origin"] {
  if (!/^\([^()]+\)$/.test(value)) invalid("invalid space vector.");
  return triple(
    value
      .slice(1, -1)
      .split(",")
      .map((x) => (x.trim() ? Number(x) : NaN)),
  );
}
function numbers(value: string): NrrdVolume["origin"] {
  return triple(value.trim().split(/\s+/).map(Number));
}

/** Maps a voxel coordinate to the file's named physical space, including oblique orientations. */
export function nrrdWorldPoint(
  volume: NrrdVolume,
  x: number,
  y: number,
  z: number,
): NrrdVolume["origin"] {
  const [a, b, c] = volume.directions,
    o = volume.origin;
  return [
    o[0] + x * a[0] + y * b[0] + z * c[0],
    o[1] + x * a[1] + y * b[1] + z * c[1],
    o[2] + x * a[2] + y * b[2] + z * c[2],
  ];
}

/** Returns the storage index for an integer voxel coordinate in file-axis order. */
export function nrrdVoxelIndex(
  volume: NrrdVolume,
  x: number,
  y: number,
  z: number,
): number {
  const [width, height, depth] = volume.sizes;
  if (
    !Number.isInteger(x) ||
    x < 0 ||
    x >= width ||
    !Number.isInteger(y) ||
    y < 0 ||
    y >= height ||
    !Number.isInteger(z) ||
    z < 0 ||
    z >= depth
  )
    throw new RangeError("Voxel coordinate outside volume.");
  return x + width * (y + height * z);
}

/** Converts a flat voxel index back to its three file coordinates. */
export function nrrdVoxelCoordinates(
  volume: NrrdVolume,
  index: number,
): NrrdVolume["origin"] {
  if (!Number.isInteger(index) || index < 0 || index >= volume.data.length)
    throw new RangeError("Voxel index outside volume.");
  const [width, height] = volume.sizes;
  const row = Math.floor(index / width);
  return [index % width, row % height, Math.floor(row / height)];
}

/** Finds scalar extrema, ignoring NaN voxels. An all-NaN volume yields [Infinity, -Infinity]. */
export function nrrdValueRange(volume: NrrdVolume): readonly [number, number] {
  return scalarRange(volume.data, false);
}

function scalarRange(
  data: Scalars,
  finiteOnly: boolean,
): readonly [number, number] {
  let min = Infinity,
    max = -Infinity;
  for (const value of data) {
    if (finiteOnly && !Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}
function displayWindow(data: Scalars): readonly [number, number] {
  const range = scalarRange(data, true);
  return range[0] <= range[1] ? range : [0, 0];
}

/** Resolves a file-axis slice to its backing voxel strides. */
function nrrdSliceLayout(volume: NrrdVolume, axis: 0 | 1 | 2, index: number) {
  const { sizes } = volume;
  if (
    ![0, 1, 2].includes(axis) ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= sizes[axis]
  )
    throw new RangeError("NRRD slice outside volume.");
  const [u, v] = [0, 1, 2].filter((i) => i !== axis);
  return {
    u,
    v,
    width: sizes[u],
    height: sizes[v],
    strides: [1, sizes[0], sizes[0] * sizes[1]],
  };
}

/** Describes a slice in the volume's named physical space. The origin is the
 * center of the first pixel. Column and row steps retain oblique and reflected
 * axes. The physical extent includes half a voxel beyond each end pixel.
 */
export function nrrdSlicePlane(
  volume: NrrdVolume,
  axis: 0 | 1 | 2,
  index: number,
) {
  const { u, v, width, height } = nrrdSliceLayout(volume, axis, index);
  const voxel = [0, 0, 0];
  voxel[axis] = index;
  const columnStep = volume.directions[u],
    rowStep = volume.directions[v];
  return {
    width,
    height,
    origin: nrrdWorldPoint(volume, voxel[0], voxel[1], voxel[2]),
    columnStep,
    rowStep,
    planeWidth: width * Math.hypot(...columnStep),
    planeHeight: height * Math.hypot(...rowStep),
  };
}

/** Extracts a 2D voxel plane. The first remaining file axis increases fastest. */
export function sliceNrrd(volume: NrrdVolume, axis: 0 | 1 | 2, index: number) {
  const { data } = volume;
  const { u, v, width, height, strides } = nrrdSliceLayout(volume, axis, index);
  const pixels = data.slice(0, width * height);
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      pixels[row * width + col] =
        data[index * strides[axis] + row * strides[v] + col * strides[u]];
  return { width, height, data: pixels };
}

/** Converts a file-axis slice to grayscale RGBA8 using a scalar display window.
 * Omitting the window uses the finite scalar range of the entire volume. Threshold endpoints are inclusive. NaN voxels produce transparent black.
 */
export function renderNrrdSlice(
  volume: NrrdVolume,
  axis: 0 | 1 | 2,
  index: number,
  window?: readonly [number, number],
  threshold: readonly [number, number] = [-Infinity, Infinity],
) {
  const [low, high] =
      window ?? volume.displayWindow ?? displayWindow(volume.data),
    [min, max] = threshold;
  if (
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    (window ? low >= high : low > high) ||
    !(min <= max)
  )
    throw new RangeError(
      "Expected an increasing finite display window and ordered thresholds.",
    );
  const { width, height, data } = sliceNrrd(volume, axis, index);
  const rgba = new Uint8ClampedArray(data.length * 4);
  const span = high - low;
  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    const t =
      value <= low
        ? 0
        : value >= high
          ? 1
          : Number.isFinite(span)
            ? (value - low) / span
            : (value * 0.5 - low * 0.5) / (high * 0.5 - low * 0.5);
    const gray = Math.floor(255 * t);
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = gray;
    rgba[4 * i + 3] = value >= min && value <= max ? 255 : 0;
  }
  return { width, height, data: rgba };
}

/** Loads attached 3D NRRD scalar grids, including text, raw binary and gzip payloads. */
export function createNrrdLoader(
  options: MeshLoaderOptions & { segmentation?: boolean } = {},
): AssetLoader<NrrdVolume> & {
  parse(file: ArrayBuffer): Promise<NrrdVolume>;
  setSegmentation(enabled: boolean): void;
} {
  const settings = meshLoaderSettings(options, "NRRD");
  let segmentation = options.segmentation ?? false;
  async function parse(
    file: ArrayBuffer,
    url: string,
    labels: boolean,
  ): Promise<NrrdVolume> {
    if (file.byteLength > settings.maximumBytes)
      invalid("file exceeds maximumBytes.");
    const bytes = new Uint8Array(file);
    let i = 0,
      start = 0;
    for (; i < Math.min(bytes.length, 65536); i++) {
      if (bytes[i] !== 10) continue;
      if (i === start || (i === start + 1 && bytes[start] === 13)) break;
      start = i + 1;
    }
    if (i === Math.min(bytes.length, 65536))
      invalid("missing or oversized header.");
    const decode = settings.decode;
    if (!decode)
      throw new FourError("ASSET_LOAD_FAILED", "NRRD requires a text decoder.");
    const lines = decode(file.slice(0, start))
      .replace(/\r?\n$/, "")
      .split(/\r?\n/);
    if (!/^NRRD000[1-5]$/.test(lines.shift() ?? ""))
      invalid("unknown signature.");
    const fields = new Map<string, string>(),
      metadata = new Map<string, string>();
    for (const line of lines) {
      if (line.startsWith("#")) continue;
      const colon = line.indexOf(":");
      if (colon < 1) invalid("malformed header field.");
      if (line[colon + 1] === "=") {
        metadata.set(
          line.slice(0, colon),
          line
            .slice(colon + 2)
            .replace(/\\([\\n])/g, (_, escape: string) =>
              escape === "n" ? "\n" : "\\",
            ),
        );
        continue;
      }
      const key = line.slice(0, colon).trim().toLowerCase();
      if (fields.has(key)) invalid("duplicate header field.");
      fields.set(key, line.slice(colon + 1).trim());
    }
    if (
      fields.get("dimension") !== "3" ||
      fields.has("data file") ||
      fields.has("datafile")
    )
      invalid("expected an attached 3D scalar grid.");
    for (const key of ["byte skip", "line skip", "byteskip", "lineskip"])
      if (fields.has(key) && fields.get(key) !== "0")
        invalid("nonzero skips are unsupported.");
    const sizes = numbers(fields.get("sizes") ?? "");
    if (!sizes.every((x) => Number.isSafeInteger(x) && x > 0))
      invalid("invalid grid dimensions.");
    const format = formats.find(([, names]) =>
      names.split(",").includes(fields.get("type")?.toLowerCase() ?? ""),
    );
    if (!format) invalid("unsupported scalar type.");
    const [ArrayType] = format,
      n = sizes[0] * sizes[1] * sizes[2],
      width = ArrayType.BYTES_PER_ELEMENT,
      expected = n * width;
    if (
      !Number.isSafeInteger(expected) ||
      expected > settings.maximumDecodedBytes
    )
      invalid("voxels exceed maximumDecodedBytes.");
    const origin = vector(fields.get("space origin") ?? "(0,0,0)");
    let directions: NrrdVolume["directions"];
    const dirs = fields.get("space directions");
    if (dirs !== undefined) {
      const match = /^(\([^()]+\))\s+(\([^()]+\))\s+(\([^()]+\))$/.exec(dirs);
      if (!match) invalid("expected three space directions.");
      directions = [vector(match[1]), vector(match[2]), vector(match[3])];
    } else {
      const [x, y, z] = numbers(fields.get("spacings") ?? "1 1 1");
      directions = [
        [x, 0, 0],
        [0, y, 0],
        [0, 0, z],
      ];
    }
    const encoding = fields.get("encoding")?.toLowerCase();
    let body = file.slice(i + 1),
      data: Scalars;
    if (encoding === "ascii" || encoding === "text" || encoding === "txt") {
      data = new ArrayType(n);
      let count = 0;
      for (const [word] of decode(body).matchAll(/\S+/g)) {
        if (count >= n) invalid("extra scalar samples.");
        const value = Number(word);
        if (
          !Number.isFinite(value) &&
          !/^[+-]?(?:nan|inf(?:inity)?)$/i.test(word)
        )
          invalid("invalid text sample.");
        const parsed = /^[+-]?inf(?:inity)?$/i.test(word)
          ? word[0] === "-"
            ? -Infinity
            : Infinity
          : value;
        data[count] = parsed;
        if (
          ArrayType !== Float32Array &&
          ArrayType !== Float64Array &&
          data[count] !== parsed
        )
          invalid("integer sample outside scalar range.");
        count++;
      }
      if (count !== n) invalid("missing scalar samples.");
    } else {
      if (encoding === "gzip" || encoding === "gz") {
        const gzip = createGzipLoader(
          (input) =>
            new Response(input)
              .body!.pipeThrough(new DecompressionStream("gzip"))
              .getReader(),
          { maximumDecodedBytes: expected, maximumExpansionRatio: 2048 },
        );
        body = await gzip.load(new Response(body), url);
      } else if (encoding === "hex") {
        const digits = decode(body).replace(/\s+/g, "");
        if (digits.length !== expected * 2 || /[^0-9a-f]/i.test(digits))
          invalid("invalid hexadecimal payload.");
        const output = new Uint8Array(expected);
        for (let j = 0; j < output.length; j++)
          output[j] = Number.parseInt(digits.slice(j * 2, j * 2 + 2), 16);
        body = output.buffer;
      } else if (encoding !== "raw") invalid("unsupported encoding.");
      if (body.byteLength !== expected)
        invalid("binary data length differs from grid dimensions.");
      const endian = fields.get("endian");
      if (width > 1 && endian !== "little" && endian !== "big")
        invalid("expected binary byte order.");
      const hostLittle = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
      if (width > 1 && (endian === "little") !== hostLittle) {
        const raw = new Uint8Array(body);
        for (let j = 0; j < raw.length; j += width)
          raw.subarray(j, j + width).reverse();
      }
      data = new ArrayType(body);
    }
    return {
      sizes,
      data,
      origin,
      directions,
      space: fields.get("space"),
      header: fields,
      metadata,
      segmentation: labels,
      displayWindow: displayWindow(data),
    };
  }
  return {
    name: "nrrd",
    setSegmentation(enabled) {
      segmentation = enabled;
    },
    parse(file) {
      return parse(file, "memory.nrrd", segmentation);
    },
    async load(response, url) {
      const labels = segmentation;
      const file = await readBoundedBytes(response, settings.maximumBytes, () =>
        invalid("file exceeds maximumBytes."),
      );
      return parse(file, url, labels);
    },
  };
}
