import { readBoundedBytes } from "./bounded-body.js";
import { latin1 } from "./latin1.js";
import { encodeFloat16, FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";

/** Linear Radiance texels with bottom-row-first native UV orientation. */
export interface RgbeAsset<
  T extends Float32Array | Uint16Array = Float32Array,
> {
  readonly width: number;
  readonly height: number;
  /** Four linear channels per pixel. Half-precision storage contains binary16 words. */
  readonly data: T;
  readonly colorSpace: "linear";
  /** Informational Radiance header values, separate from the decoded radiance. */
  readonly exposure: number;
  readonly gamma: number;
}

/** Independent limits on the file and the decoded RGBA floats plus RLE scanline scratch. */
export interface RgbeLoaderOptions<S extends "half" | "float" = "float"> {
  /** Decode directly to float32 samples (default) or packed binary16 words. */
  readonly sampleType?: S;
  readonly maximumBytes?: number;
  readonly maximumDecodedBytes?: number;
}

function reject(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "rgbe" },
  });
}

/** Parses ASCII header records without scanning or decoding the pixel payload as text. */
function readHeader(bytes: Uint8Array) {
  const header = bytes.subarray(0, 65536);
  let cursor = 0;
  function line(): string {
    const end = header.indexOf(10, cursor);
    if (end < 0 || end - cursor > 4096)
      reject("Unterminated or oversized Radiance header.");
    const value = latin1(header.subarray(cursor, end)).trim();
    cursor = end + 1;
    return value;
  }
  const magic = line();
  if (magic !== "#?RADIANCE" && magic !== "#?RGBE")
    reject("Invalid Radiance identifier.");
  let format = false,
    gamma = 1,
    exposure = 1;
  for (let field = line(); field; field = line()) {
    const equal = field.indexOf("=");
    if (equal < 0 || field.startsWith("#")) continue;
    const key = field.slice(0, equal).trim(),
      value = field.slice(equal + 1).trim();
    if (key === "FORMAT") {
      if (format || value !== "32-bit_rle_rgbe")
        reject("Expected one Radiance RGBE format declaration.");
      format = true;
    } else if (key === "EXPOSURE" || key === "GAMMA") {
      const numeric = Number(value);
      if (
        !/^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ||
        !Number.isFinite(numeric) ||
        numeric <= 0
      )
        reject("Invalid Radiance exposure or gamma.");
      if (key === "EXPOSURE") {
        exposure *= numeric;
        if (!Number.isFinite(exposure) || exposure === 0)
          reject("Invalid cumulative Radiance exposure.");
      } else gamma = numeric;
    }
  }
  const dimensions = /^([+-])([XY])\s+(\d+)\s+([+-])([XY])\s+(\d+)$/.exec(
    line(),
  );
  if (!format || !dimensions || dimensions[2] === dimensions[5])
    reject("Invalid Radiance format or dimensions.");
  const major = Number(dimensions[3]),
    minor = Number(dimensions[6]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    major <= 0 ||
    minor <= 0
  )
    reject("Radiance dimensions must be positive safe integers.");
  const majorIsX = dimensions[2] === "X";
  return {
    width: majorIsX ? major : minor,
    height: majorIsX ? minor : major,
    major,
    minor,
    majorIsX,
    majorPositive: dimensions[1] === "+",
    minorPositive: dimensions[4] === "+",
    cursor,
    exposure,
    gamma,
  };
}

/** Decodes channel RLE and the older interleaved RGBE literal/repeat representation. */
function decode<T extends Float32Array | Uint16Array>(
  bytes: Uint8Array,
  budget: number,
  Storage: { new (length: number): T; readonly BYTES_PER_ELEMENT: number },
  sample: (value: number) => number,
): RgbeAsset<T> {
  const h = readHeader(bytes);
  let cursor = h.cursor;
  const modern =
    h.minor >= 8 &&
    h.minor <= 32767 &&
    bytes[cursor] === 2 &&
    bytes[cursor + 1] === 2 &&
    (bytes[cursor + 2] & 128) === 0;
  const scratchBytes = modern ? 4 * h.minor : 0;
  if (
    h.major >
    Math.floor(
      (budget - scratchBytes) / (4 * Storage.BYTES_PER_ELEMENT * h.minor),
    )
  )
    reject("Radiance texels exceed maximumDecodedBytes.");
  if (bytes.length - cursor < 4 * h.major)
    reject("Truncated Radiance scanlines.");
  const data = new Storage(h.width * h.height * 4);
  const alpha = sample(1);
  const scanline = new Uint8Array(scratchBytes);
  const minorStride = (h.majorIsX ? h.width : 1) * (h.minorPositive ? 1 : -1);
  for (let row = 0; row < h.major; row++) {
    const major = h.majorPositive ? row : h.major - 1 - row;
    const minor = h.minorPositive ? 0 : h.minor - 1;
    const first = h.majorIsX
      ? major + h.width * minor
      : minor + h.width * major;
    let offset = 4 * first;
    const write = (r: number, g: number, b: number, e: number): void => {
      const scale = e === 0 ? 0 : 2 ** (e - 128) / 255;
      data[offset] = sample(r * scale);
      data[offset + 1] = sample(g * scale);
      data[offset + 2] = sample(b * scale);
      data[offset + 3] = alpha;
      offset += 4 * minorStride;
    };
    if (modern) {
      if (
        bytes[cursor] !== 2 ||
        bytes[cursor + 1] !== 2 ||
        ((bytes[cursor + 2] << 8) | bytes[cursor + 3]) !== h.minor
      )
        reject("Invalid Radiance scanline width.");
      cursor += 4;
      for (let channel = 0; channel < 4; channel++) {
        let at = channel * h.minor;
        const end = at + h.minor;
        while (at < end) {
          if (cursor >= bytes.length) reject("Truncated Radiance RLE packet.");
          const code = bytes[cursor++],
            run = code > 128,
            count = run ? code - 128 : code;
          if (
            count === 0 ||
            count > end - at ||
            cursor + (run ? 1 : count) > bytes.length
          )
            reject("Invalid Radiance RLE packet.");
          if (run) scanline.fill(bytes[cursor++], at, at + count);
          else {
            scanline.set(bytes.subarray(cursor, cursor + count), at);
            cursor += count;
          }
          at += count;
        }
      }
      for (let i = 0; i < h.minor; i++)
        write(
          scanline[i],
          scanline[h.minor + i],
          scanline[2 * h.minor + i],
          scanline[3 * h.minor + i],
        );
    } else {
      let r = 0,
        g = 0,
        b = 0,
        e = 0,
        shift = 1,
        i = 0;
      while (i < h.minor) {
        if (cursor + 4 > bytes.length) reject("Truncated Radiance pixel.");
        const start = cursor;
        cursor += 4;
        if (
          bytes[start] === 1 &&
          bytes[start + 1] === 1 &&
          bytes[start + 2] === 1
        ) {
          const count = bytes[start + 3] * shift;
          if (i === 0 || !Number.isSafeInteger(shift) || count > h.minor - i)
            reject("Invalid legacy Radiance repeat.");
          for (let j = 0; j < count; j++) write(r, g, b, e);
          i += count;
          shift *= 256;
        } else {
          r = bytes[start];
          g = bytes[start + 1];
          b = bytes[start + 2];
          e = bytes[start + 3];
          write(r, g, b, e);
          i++;
          shift = 1;
        }
      }
    }
  }
  if (cursor !== bytes.length) reject("Unexpected data after Radiance pixels.");
  return {
    width: h.width,
    height: h.height,
    data,
    colorSpace: "linear",
    gamma: h.gamma,
    exposure: h.exposure,
  };
}

/** Loads encoded RGBE files or parses their bytes directly with the selected output representation. */
export interface RgbeLoader<
  T extends Uint16Array | Float32Array,
> extends AssetLoader<RgbeAsset<T>> {
  /** Parses a bounded Radiance buffer with the same byte limits as response loading. */
  parse(buffer: ArrayBuffer): RgbeAsset<T>;
}

/** Loads bottom-row-first float32 RGBA radiance. */
export function createRgbeLoader(
  options?: RgbeLoaderOptions,
): RgbeLoader<Float32Array>;
/** Loads bottom-row-first binary16 RGBA radiance. */
export function createRgbeLoader(
  options: RgbeLoaderOptions<"half"> & { sampleType: "half" },
): RgbeLoader<Uint16Array>;
/** Loads Radiance images with a runtime-selected sample type. */
export function createRgbeLoader(
  options: RgbeLoaderOptions<"half" | "float">,
): RgbeLoader<Uint16Array | Float32Array>;
export function createRgbeLoader(
  options: RgbeLoaderOptions<"half" | "float"> = {},
): RgbeLoader<Uint16Array | Float32Array> {
  const maximumBytes = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  const maximumDecodedBytes =
    options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  const sampleType = options.sampleType ?? "float";
  if (sampleType !== "half" && sampleType !== "float")
    throw new RangeError("Unknown Radiance sample type.");
  for (const limit of [maximumBytes, maximumDecodedBytes])
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError(
        "Radiance byte limits must be positive safe integers.",
      );
  function parse(buffer: ArrayBuffer) {
    if (buffer.byteLength > maximumBytes)
      reject("Radiance file exceeds maximumBytes.");
    const bytes = new Uint8Array(buffer);
    return sampleType === "half"
      ? decode(bytes, maximumDecodedBytes, Uint16Array, encodeFloat16)
      : decode(bytes, maximumDecodedBytes, Float32Array, (value) => value);
  }
  return {
    name: "rgbe",
    parse,
    async load(response) {
      return parse(
        await readBoundedBytes(response, maximumBytes, () =>
          reject("Radiance file exceeds maximumBytes."),
        ),
      );
    },
  };
}
