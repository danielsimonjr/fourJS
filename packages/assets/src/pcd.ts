import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  linearMeshChannel,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** A PCD point list in file order, with original organized grid dimensions and optional scalar attributes. */
export interface PcdAsset {
  readonly mode: "points";
  readonly width: number;
  readonly height: number;
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly colors?: Float32Array;
  readonly intensity?: Float32Array;
  readonly labels?: Int32Array | Uint32Array;
}

/** Encoded file and decoded attribute limits. Compressed input also budgets the LZF output. */
export interface PcdLoaderOptions extends Pick<
  MeshLoaderOptions,
  "maximumBytes" | "maximumDecodedBytes"
> {
  /** Byte order of binary field values, including packed color words. Defaults to little-endian. */
  readonly littleEndian?: boolean;
}
interface Field {
  name: string;
  size: number;
  type: string;
  count: number;
  offset: number;
}

function invalid(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "pcd" },
  });
}

/** Parses a safe integer header parameter. */
function count(value: string | undefined): number {
  if (
    value === undefined ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    invalid("Invalid PCD count.");
  return Number(value);
}

function header(bytes: Uint8Array) {
  const prefix = bytes.subarray(0, 65536),
    lines = new Map<string, string[]>();
  let cursor = 0;
  while (cursor < prefix.length) {
    const end = prefix.indexOf(10, cursor);
    if (end < 0 || end - cursor > 8192)
      invalid("Missing or oversized PCD header.");
    const line = String.fromCharCode(...prefix.subarray(cursor, end))
      .split("#", 1)[0]
      .trim();
    cursor = end + 1;
    if (!line) continue;
    const [raw, ...tokens] = line.split(/\s+/),
      name = raw.toUpperCase();
    if (lines.has(name)) invalid("Duplicate PCD header record.");
    lines.set(name, tokens);
    if (name === "DATA") break;
  }
  const encoding = lines.get("DATA")?.[0]?.toLowerCase();
  if (!encoding || !["ascii", "binary", "binary_compressed"].includes(encoding))
    invalid("Unsupported or missing PCD DATA encoding.");
  const names = lines.get("FIELDS"),
    sizes = lines.get("SIZE"),
    types = lines.get("TYPE"),
    counts = lines.get("COUNT");
  if (
    !names?.length ||
    sizes?.length !== names.length ||
    types?.length !== names.length ||
    (counts && counts.length !== names.length)
  )
    invalid("Inconsistent PCD field declarations.");
  let stride = 0;
  const byName = new Map<string, Field>();
  const fields = names.map((name, i) => {
    const size = count(sizes[i]),
      type = types[i],
      n = counts ? count(counts[i]) : 1;
    if (
      !n ||
      (type === "F"
        ? ![4, 8].includes(size)
        : !["I", "U"].includes(type) || ![1, 2, 4, 8].includes(size))
    )
      invalid("Unsupported PCD field type, width or COUNT.");
    if (name !== "_" && byName.has(name)) invalid("Duplicate PCD field name.");
    const field = { name, size, type, count: n, offset: stride };
    byName.set(name, field);
    stride += size * n;
    if (!Number.isSafeInteger(stride))
      invalid("PCD point stride is too large.");
    return field;
  });
  const widthValue = lines.get("WIDTH")?.[0],
    heightValue = lines.get("HEIGHT")?.[0],
    pointsValue = lines.get("POINTS")?.[0];
  const width = count(widthValue ?? pointsValue),
    height = count(heightValue ?? "1");
  const points =
    pointsValue === undefined ? width * height : count(pointsValue);
  if (
    !Number.isSafeInteger(points) ||
    points !== width * height ||
    height === 0
  )
    invalid("Invalid organized PCD point count.");
  for (const key of ["x", "y", "z"])
    if (!byName.has(key)) invalid("PCD requires x, y and z positions.");
  const normal = ["normal_x", "normal_y", "normal_z"].filter((x) =>
    byName.has(x),
  ).length;
  if (normal !== 0 && normal !== 3) invalid("Incomplete PCD normal vector.");
  const packed = byName.get("rgba") ?? byName.get("rgb");
  if (packed && packed.size !== 4)
    invalid("PCD packed color must occupy four bytes.");
  const label = byName.get("label"),
    intensity = byName.has("intensity");
  if (label?.type === "F") invalid("PCD labels require an integer field.");
  for (const key of [
    "x",
    "y",
    "z",
    "normal_x",
    "normal_y",
    "normal_z",
    "intensity",
    "label",
    "rgb",
    "rgba",
  ]) {
    const field = byName.get(key);
    if (field && field.count !== 1)
      invalid("PCD geometry attributes must be scalar fields.");
  }
  return {
    encoding,
    cursor,
    fields,
    width,
    height,
    points,
    stride,
    normal: normal === 3,
    packed,
    label,
    intensity,
  };
}

/** Expands LZF literals and overlapping backward references to the exact declared size. */
function lzf(input: Uint8Array, length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let src = 0,
    dst = 0;
  while (src < input.length) {
    const ctl = input[src++];
    if (ctl < 32) {
      const n = ctl + 1;
      if (src + n > input.length || dst + n > length)
        invalid("Invalid PCD LZF literal.");
      out.set(input.subarray(src, src + n), dst);
      src += n;
      dst += n;
    } else {
      let n = ctl >> 5;
      if (n === 7) {
        if (src >= input.length) invalid("Truncated PCD LZF length.");
        n += input[src++];
      }
      if (src >= input.length) invalid("Truncated PCD LZF offset.");
      let ref = dst - 1 - ((ctl & 31) << 8) - input[src++];
      n += 2;
      if (ref < 0 || dst + n > length) invalid("Invalid PCD LZF reference.");
      for (let i = 0; i < n; i++) out[dst++] = out[ref++];
    }
  }
  if (dst !== length) invalid("Incomplete PCD LZF output.");
  return out;
}

/** Reads a declared scalar from a binary PCD record or column. Packed colors preserve their raw bits. */
function readBinary(
  view: DataView,
  at: number,
  field: Field,
  packed: boolean,
  littleEndian: boolean,
): number {
  const { type, size } = field;
  if (packed) return view.getUint32(at, littleEndian);
  if (type === "F")
    return size === 4
      ? view.getFloat32(at, littleEndian)
      : view.getFloat64(at, littleEndian);
  if (type === "U") {
    if (size === 1) return view.getUint8(at);
    if (size === 2) return view.getUint16(at, littleEndian);
    if (size === 4) return view.getUint32(at, littleEndian);
    return Number(view.getBigUint64(at, littleEndian));
  }
  if (size === 1) return view.getInt8(at);
  if (size === 2) return view.getInt16(at, littleEndian);
  if (size === 4) return view.getInt32(at, littleEndian);
  return Number(view.getBigInt64(at, littleEndian));
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Loads ASCII, interleaved binary and LZF-compressed field-major PCD point clouds. */
export function createPcdLoader(
  options: PcdLoaderOptions = {},
): AssetLoader<PcdAsset> & {
  /** Parses bytes already in memory using the configured file and decoded limits. */
  parse(data: ArrayBuffer | Uint8Array<ArrayBuffer>): PcdAsset;
} {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "PCD",
  );
  const littleEndian = options.littleEndian ?? true;
  function parse(data: ArrayBuffer | Uint8Array<ArrayBuffer>): PcdAsset {
    if (data.byteLength > maximumBytes) invalid("PCD exceeds maximumBytes.");
    const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
    const h = header(bytes);
    const compressed = h.encoding === "binary_compressed",
      ascii = h.encoding === "ascii";
    const rawSize = h.points * h.stride;
    const outputBytes =
      h.points *
      4 *
      (3 +
        (h.normal ? 3 : 0) +
        (h.packed ? 4 : 0) +
        (h.intensity ? 1 : 0) +
        (h.label ? 1 : 0));
    if (
      !Number.isSafeInteger(rawSize) ||
      outputBytes + (compressed ? rawSize : 0) > maximumDecodedBytes
    )
      invalid("PCD buffers exceed maximumDecodedBytes.");
    let body = bytes.subarray(h.cursor);
    if (!ascii) {
      let end = rawSize;
      if (compressed) {
        if (body.length < 8) invalid("Truncated compressed PCD header.");
        const sizes = new DataView(body.buffer, body.byteOffset, 8);
        end = 8 + sizes.getUint32(0, true);
        if (sizes.getUint32(4, true) !== rawSize)
          invalid("PCD uncompressed size does not match its fields.");
      }
      // PCL's memory-mapped writer may leave zero-filled page padding after the last record.
      if (end > body.length || body.subarray(end).some((b) => b !== 0))
        invalid("Invalid PCD binary payload length or padding.");
      if (compressed) body = lzf(body.subarray(8, end), rawSize);
    }
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const positions = new Float32Array(h.points * 3),
      normals = h.normal ? new Float32Array(h.points * 3) : undefined,
      colors = h.packed ? new Float32Array(h.points * 4) : undefined;
    const intensity = h.intensity ? new Float32Array(h.points) : undefined;
    const labels = h.label
      ? h.label.type === "U"
        ? new Uint32Array(h.points)
        : new Int32Array(h.points)
      : undefined;
    const rgbBits = new DataView(new ArrayBuffer(4));
    let cursor = 0;
    const space = (b: number) => b === 32 || (b >= 9 && b <= 13);
    let rowEnd = body.length;
    function skipBlank(): void {
      while (cursor < body.length) {
        if (space(body[cursor])) {
          cursor++;
          continue;
        }
        if (body[cursor] !== 35) break;
        const newline = body.indexOf(10, cursor);
        cursor = newline < 0 ? body.length : newline + 1;
      }
    }
    function token(field: Field): number {
      while (cursor < rowEnd && space(body[cursor])) cursor++;
      const start = cursor;
      while (cursor < rowEnd && !space(body[cursor])) cursor++;
      if (cursor === start || cursor - start > 128)
        invalid("Missing or oversized PCD ASCII field.");
      const text = String.fromCharCode(...body.subarray(start, cursor));
      if (!(field.type === "F" ? decimal : /^[+-]?\d+$/).test(text))
        invalid("Invalid PCD ASCII scalar.");
      const value = Number(text);
      if (field.type !== "F") {
        const range = 2 ** (8 * field.size - (field.type === "I" ? 1 : 0));
        if (
          !Number.isSafeInteger(value) ||
          value < (field.type === "I" ? -range : 0) ||
          value >= range
        )
          invalid("PCD integer exceeds its declared width.");
      }
      if (field === h.packed && field.type === "F") {
        rgbBits.setFloat32(0, value, true);
        return rgbBits.getUint32(0, true);
      }
      return value;
    }
    for (let i = 0; i < h.points; i++) {
      if (ascii) {
        skipBlank();
        const newline = body.indexOf(10, cursor);
        rowEnd = newline < 0 ? body.length : newline;
      }
      for (const f of h.fields) {
        const packed = f === h.packed;
        const offset = compressed
          ? f.offset * h.points + i * f.size * f.count
          : i * h.stride + f.offset;
        const value = ascii
          ? token(f)
          : readBinary(view, offset, f, packed, littleEndian);
        if (ascii) for (let extra = 1; extra < f.count; extra++) token(f);
        if (packed && colors) {
          for (let c = 0; c < 3; c++)
            colors[4 * i + c] = linearMeshChannel(
              ((value >>> (16 - 8 * c)) & 255) / 255,
            );
          colors[4 * i + 3] = f.name === "rgba" ? (value >>> 24) / 255 : 1;
        } else if (f.name === "label" && labels) {
          if (
            !Number.isInteger(value) ||
            value < (h.label?.type === "U" ? 0 : -2147483648) ||
            value > (h.label?.type === "U" ? 4294967295 : 2147483647)
          )
            invalid("PCD label exceeds its native integer range.");
          labels[i] = value;
        } else {
          const stream =
            f.name === "intensity"
              ? intensity
              : f.name === "x" || f.name === "y" || f.name === "z"
                ? positions
                : f.name === "normal_x" ||
                    f.name === "normal_y" ||
                    f.name === "normal_z"
                  ? normals
                  : undefined;
          if (!stream) continue;
          if (!Number.isFinite(Math.fround(value)))
            invalid("PCD attributes must fit finite float32 values.");
          if (f.name === "intensity") stream[i] = value;
          else stream[3 * i + "xyz".indexOf(f.name.at(-1)!)] = value;
        }
      }
      if (ascii) {
        while (cursor < rowEnd && space(body[cursor])) cursor++;
        if (cursor < rowEnd && body[cursor] !== 35)
          invalid("Unexpected PCD ASCII field.");
        cursor = rowEnd;
      }
    }
    if (ascii) {
      skipBlank();
      if (cursor !== body.length)
        invalid("Unexpected data after the declared PCD points.");
    }
    return {
      mode: "points",
      width: h.width,
      height: h.height,
      positions,
      normals,
      colors,
      intensity,
      labels,
    };
  }
  return {
    name: "pcd",
    parse,
    async load(response) {
      return parse(
        await readBoundedBytes(response, maximumBytes, () =>
          invalid("PCD exceeds maximumBytes."),
        ),
      );
    },
  };
}
