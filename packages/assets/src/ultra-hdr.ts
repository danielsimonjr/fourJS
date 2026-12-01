import { readBoundedBytes } from "./bounded-body.js";
import { encodeFloat16, FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import { probeJpeg } from "./image-probe.js";
import type { TexelDecodeLike } from "./texture.js";

/** A linear sRGB, bottom-row-first, binary16 source for a native 2D texture. */
export interface UltraHdrImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array<ArrayBuffer>;
  readonly format: "rgba16float";
  readonly colorSpace: "linear";
}

/** Linear HDR radiance as four float32 samples per bottom-row-first pixel. */
export interface UltraHdrFloatImage {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array<ArrayBuffer>;
  readonly format: "rgba32float";
  readonly colorSpace: "linear";
}

/** JPEG decoder and budgets for reconstructing an SDR base plus its HDR gain map. */
export interface UltraHdrLoaderOptions<S extends "half" | "float" = "half"> {
  /** Return uploadable binary16 bytes (default) or four float32 samples per pixel. */
  readonly sampleType?: S;
  /** Decode raw, unrotated JPEG components to top-row-first RGBA8 without ICC conversion. */
  readonly decodeJpeg: TexelDecodeLike;
  /** Linear peak luminance relative to diffuse white. Defaults to full authored headroom. */
  readonly displayBoost?: number;
  readonly maximumBytes?: number;
  /** Combined byte ceiling for the two decoded JPEGs plus the output texture. */
  readonly maximumDecodedBytes?: number;
}

function reject(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "ultra-hdr" },
  });
}

const text = new TextDecoder();
const xmpHeader = "http://ns.adobe.com/xap/1.0/\0",
  isoHeader = "urn:iso:std:iso:ts:21496:-1\0";
function hasPrefix(bytes: Uint8Array, prefix: string): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++)
    if (bytes[i] !== prefix.charCodeAt(i)) return false;
  return true;
}

interface Channel {
  min: number;
  max: number;
  gamma: number;
  baseOffset: number;
  alternateOffset: number;
}
interface GainMetadata {
  channels: Channel[];
  baseHeadroom: number;
  alternateHeadroom: number;
  useBase: boolean;
}

function isoMetadata(bytes: Uint8Array): GainMetadata {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 5 || v.getUint16(0) !== 0)
    reject("Unsupported ISO gain map metadata version.");
  const flags = bytes[4];
  let at = 5;
  function word(signed = false) {
    if (at + 4 > bytes.length) reject("Truncated ISO gain map metadata.");
    const value = signed ? v.getInt32(at) : v.getUint32(at);
    at += 4;
    return value;
  }
  const denominator = flags & 8 ? word() : undefined;
  const fraction = (signed = false) => word(signed) / (denominator ?? word());
  const baseHeadroom = fraction(),
    alternateHeadroom = fraction();
  const channels = Array.from({ length: flags & 128 ? 3 : 1 }, () => ({
    min: fraction(true),
    max: fraction(true),
    gamma: fraction(),
    baseOffset: fraction(true),
    alternateOffset: fraction(true),
  }));
  return {
    channels,
    baseHeadroom,
    alternateHeadroom,
    useBase: !!(flags & 64),
  };
}

function xmpMetadata(xml: string): GainMetadata | undefined {
  const prefix =
    /xmlns:([\w.-]+)\s*=\s*["']http:\/\/ns\.adobe\.com\/hdr-gain-map\/1\.0\/["']/.exec(
      xml,
    )?.[1];
  if (!prefix) return undefined;
  const get = (name: string) => {
    const key = prefix.replaceAll(".", "\\.") + ":" + name;
    const attribute = new RegExp(
      "\\b" + key + "\\s*=\\s*(?:\"([^\"<>]*)\"|'([^'<>]*)')",
    ).exec(xml);
    if (attribute) return [(attribute[1] ?? attribute[2]).trim()];
    const tag = new RegExp(
      "<" + key + "\\s*>([\\s\\S]*?)</" + key + "\\s*>",
    ).exec(xml);
    if (!tag) return undefined;
    const list = Array.from(
      tag[1].matchAll(/<(?:[\w.-]+:)?li\s*>([^<>]*)<\/(?:[\w.-]+:)?li\s*>/g),
      (m) => m[1].trim(),
    );
    return list.length ? list : [tag[1].trim()];
  };
  if (get("Version")?.[0] !== "1.0")
    reject("Unsupported XMP gain map version.");
  const values = (name: string, fallback: number) => {
    const strings = get(name);
    if (!strings) return [fallback];
    if (strings.length !== 1 && strings.length !== 3)
      reject("Expected one or three gain map channel values.");
    return strings.map((v) => (v !== "" ? Number(v) : NaN));
  };
  const min = values("GainMapMin", 0),
    max = values("GainMapMax", 1),
    gamma = values("Gamma", 1),
    sdr = values("OffsetSDR", 1 / 64),
    hdr = values("OffsetHDR", 1 / 64);
  const backward = get("BaseRenditionIsHDR")?.[0].toLowerCase() === "true";
  const baseOffset = backward ? hdr : sdr,
    alternateOffset = backward ? sdr : hdr;
  const sdrHeadroom = values("HDRCapacityMin", 0)[0],
    hdrHeadroom = values("HDRCapacityMax", 1)[0];
  if (sdrHeadroom >= hdrHeadroom) reject("Invalid XMP display headroom range.");
  const channels = Array.from({ length: 3 }, (_, i) => ({
    min: min[i] ?? min[0],
    max: max[i] ?? max[0],
    gamma: gamma[i] ?? gamma[0],
    baseOffset: baseOffset[i] ?? baseOffset[0],
    alternateOffset: alternateOffset[i] ?? alternateOffset[0],
  }));
  return {
    channels,
    baseHeadroom: backward ? hdrHeadroom : sdrHeadroom,
    alternateHeadroom: backward ? sdrHeadroom : hdrHeadroom,
    useBase: true,
  };
}

// MPF offsets use the TIFF byte-order marker as their origin, not the JPEG SOI.
function secondaryEntry(tiff: Uint8Array) {
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (tiff.length < 8) reject("Truncated MPF header.");
  const order = v.getUint16(0),
    little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || v.getUint16(2, little) !== 42)
    reject("Invalid MPF byte order or signature.");
  const dir = v.getUint32(4, little);
  if (dir + 2 > tiff.length) reject("Invalid MPF directory offset.");
  const count = v.getUint16(dir, little);
  if (dir + 2 + 12 * count > tiff.length) reject("Truncated MPF directory.");
  for (let i = 0; i < count; i++) {
    const tag = dir + 2 + 12 * i;
    if (v.getUint16(tag, little) !== 0xb002) continue;
    const size = v.getUint32(tag + 4, little),
      entries = v.getUint32(tag + 8, little);
    if (
      v.getUint16(tag + 2, little) !== 7 ||
      size < 32 ||
      size % 16 ||
      entries + size > tiff.length
    )
      reject("Invalid MPF image entries.");
    return {
      offset: tiff.byteOffset + v.getUint32(entries + 24, little),
      length: v.getUint32(entries + 20, little),
    };
  }
  return reject("Missing MPF image entries.");
}

// Scan JPEG segments, including progressive scans, without interpreting metadata-looking bytes
// inside length-prefixed payloads or byte-stuffed entropy data as image boundaries.
function jpeg(bytes: Uint8Array, start: number) {
  if (bytes[start] !== 255 || bytes[start + 1] !== 216)
    reject("Expected an embedded JPEG image.");
  let at = start + 2,
    scan = false,
    xmp: Uint8Array | undefined,
    iso: Uint8Array | undefined,
    secondary: ReturnType<typeof secondaryEntry> | undefined;
  const icc: Uint8Array[] = [];
  let iccCount = 0;
  while (at < bytes.length) {
    if (scan) at = bytes.indexOf(255, at);
    if (at < 0 || bytes[at++] !== 255) reject("Invalid JPEG marker.");
    while (bytes[at] === 255) at++;
    const marker = bytes[at++];
    if (scan && (marker === 0 || (marker >= 208 && marker <= 215))) continue;
    if (marker === 217) {
      if (icc.length !== iccCount || Array.from(icc).some((chunk) => !chunk))
        reject("Incomplete JPEG color profile.");
      return {
        end: at,
        encoded: bytes.slice(start, at).buffer,
        xmp,
        iso,
        secondary,
        icc,
      };
    }
    if (marker === 216 || at + 2 > bytes.length)
      reject("Invalid embedded JPEG.");
    const length = bytes[at] * 256 + bytes[at + 1];
    if (length < 2 || at + length > bytes.length)
      reject("Truncated JPEG segment.");
    const payload = bytes.subarray(at + 2, at + length);
    if (!start && marker === 226 && hasPrefix(payload, "MPF\0"))
      secondary = secondaryEntry(payload.subarray(4));
    if (marker === 225 && hasPrefix(payload, xmpHeader))
      xmp = payload.subarray(xmpHeader.length);
    if (marker === 226 && hasPrefix(payload, isoHeader))
      iso = payload.subarray(isoHeader.length);
    if (marker === 226 && hasPrefix(payload, "ICC_PROFILE\0")) {
      const number = payload[12],
        count = payload[13];
      if (
        !number ||
        !count ||
        number > count ||
        (iccCount && iccCount !== count) ||
        icc[number - 1]
      )
        reject("Invalid ICC chunk sequence.");
      iccCount = count;
      icc[number - 1] = payload.subarray(14);
    }
    at += length;
    scan = marker === 218;
  }
  return reject("Missing JPEG end marker.");
}

const srgbToD50 = [
  0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322,
  0.0971045, 0.7141733,
];
function colorProfile(chunks: Uint8Array[]) {
  let transfer = 13; // An untagged base JPEG uses sRGB.
  if (!chunks.length) return { matrix: srgbToD50, transfer };
  const size = chunks.reduce((n, b) => n + b.length, 0);
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  const v = new DataView(bytes.buffer);
  if (
    size < 132 ||
    v.getUint32(0) > size ||
    text.decode(bytes.subarray(16, 24)) !== "RGB XYZ "
  )
    reject("Expected an RGB matrix ICC profile.");
  const n = v.getUint32(128);
  if (n > (size - 132) / 12) reject("Invalid ICC tag directory.");
  const matrix: number[] = [];
  for (let i = 0; i < n; i++) {
    const offset = 132 + i * 12,
      tag = text.decode(bytes.subarray(offset, offset + 4));
    const pos = v.getUint32(offset + 4),
      length = v.getUint32(offset + 8);
    if (tag === "cicp") {
      if (
        length < 12 ||
        pos + length > size ||
        v.getUint32(pos) !== 0x63696370 ||
        bytes[pos + 10] !== 0 ||
        bytes[pos + 11] !== 1
      )
        reject("Invalid full-range RGB ICC CICP tag.");
      transfer = bytes[pos + 9];
    }
    const c = ["rXYZ", "gXYZ", "bXYZ"].indexOf(tag);
    if (c < 0) continue;
    if (length < 20 || pos + length > size || v.getUint32(pos) !== 0x58595a20)
      reject("Invalid ICC primary tag.");
    for (let row = 0; row < 3; row++)
      matrix[row * 3 + c] = v.getInt32(pos + 8 + row * 4) / 65536;
  }
  if (
    matrix.length !== 9 ||
    Array.from(matrix).some((v) => !Number.isFinite(v))
  )
    reject("Missing ICC color primaries.");
  return { matrix, transfer };
}

function inverse(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const adj = [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ];
  const det = a * adj[0] + b * adj[3] + c * adj[6];
  if (Math.abs(det) < 1e-8) reject("Invalid ICC primary matrix.");
  return adj.map((x) => x / det);
}
function convert(from: number[], to: number[]) {
  const inv = inverse(to);
  return Array.from({ length: 9 }, (_, i) => {
    const row = i - (i % 3),
      c = i % 3;
    return (
      inv[row] * from[c] +
      inv[row + 1] * from[3 + c] +
      inv[row + 2] * from[6 + c]
    );
  });
}
function apply(matrix: number[], rgb: number[], out: number[]) {
  for (let c = 0; c < 3; c++)
    out[c] =
      matrix[c * 3] * rgb[0] +
      matrix[c * 3 + 1] * rgb[1] +
      matrix[c * 3 + 2] * rgb[2];
}

const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});

// CICP transfer characteristics use extended linear light relative to 203-nit diffuse white.
function transferTable(transfer: number): number[] {
  if (transfer === 13) return linear;
  if (transfer !== 8 && transfer !== 16 && transfer !== 18)
    reject("Unsupported ICC CICP transfer function.");
  return Array.from({ length: 256 }, (_, i) => {
    const v = i / 255;
    if (transfer === 8) return v;
    if (transfer === 16) {
      const p = v ** (1 / 78.84375);
      return (
        (10000 / 203) *
        (Math.max(0, p - 0.8359375) / (18.8515625 - 18.6875 * p)) **
          (1 / 0.1593017578125)
      );
    }
    // HLG inverse OETF. The display OOTF uses all three scene-linear channels below.
    return v <= 0.5
      ? (v * v) / 3
      : (Math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12;
  });
}

/** Reads gain-map JPEG containers from bounded responses or memory. */
export interface UltraHdrLoader<
  T extends UltraHdrImage | UltraHdrFloatImage,
> extends AssetLoader<T> {
  /** Reconstructs linear radiance with the same decoder and limits used for response loading. */
  parse(buffer: ArrayBuffer): Promise<T>;
}
/** Reconstructs Ultra HDR JPEGs to binary16 bytes using ISO 21496-1 or Adobe gain metadata. */
export function createUltraHdrLoader(
  options: UltraHdrLoaderOptions,
): UltraHdrLoader<UltraHdrImage>;
/** Reconstructs Ultra HDR JPEGs directly into float32 samples. */
export function createUltraHdrLoader(
  options: UltraHdrLoaderOptions<"float"> & { sampleType: "float" },
): UltraHdrLoader<UltraHdrFloatImage>;
/** Reconstructs Ultra HDR JPEGs with a runtime-selected output sample type. */
export function createUltraHdrLoader(
  options: UltraHdrLoaderOptions<"half" | "float">,
): UltraHdrLoader<UltraHdrImage | UltraHdrFloatImage>;
export function createUltraHdrLoader(
  options: UltraHdrLoaderOptions<"half" | "float">,
): UltraHdrLoader<UltraHdrImage | UltraHdrFloatImage> {
  const sampleType = options.sampleType ?? "half";
  if (sampleType !== "half" && sampleType !== "float")
    throw new RangeError("Unknown Ultra HDR sample type.");
  const maximum = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES,
    budget = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  const boost = options.displayBoost ?? Infinity;
  if (
    ![maximum, budget].every((n) => Number.isSafeInteger(n) && n > 0) ||
    !(boost >= 1)
  )
    throw new RangeError("Invalid Ultra HDR limits or display boost.");
  const loader: UltraHdrLoader<UltraHdrImage | UltraHdrFloatImage> = {
    name: "ultra-hdr",
    async parse(buffer) {
      if (buffer.byteLength > maximum)
        reject("Ultra HDR file exceeds maximumBytes.");
      const bytes = new Uint8Array(buffer);
      const base = jpeg(bytes, 0);
      let offset = base.end;
      while (bytes[offset] === 0) offset++;
      if (base.secondary) {
        offset = base.secondary.offset;
        if (
          offset < base.end ||
          base.secondary.length < 4 ||
          offset + base.secondary.length > bytes.length
        )
          reject("Invalid MPF secondary image range.");
      }
      const gain = jpeg(bytes, offset);
      if (base.secondary && gain.end !== offset + base.secondary.length)
        reject("Incorrect MPF secondary image length.");
      const metadata = gain.iso
        ? isoMetadata(gain.iso)
        : gain.xmp
          ? xmpMetadata(text.decode(gain.xmp))
          : undefined;
      if (!metadata) reject("Expected HDR gain map metadata.");
      const { channels, baseHeadroom, alternateHeadroom } = metadata;
      if (
        !Number.isFinite(baseHeadroom) ||
        !Number.isFinite(alternateHeadroom) ||
        baseHeadroom < 0 ||
        alternateHeadroom < 0 ||
        channels.some(
          (c) =>
            !Object.values(c).every(Number.isFinite) ||
            c.min > c.max ||
            c.gamma <= 0 ||
            Math.max(Math.abs(c.min), Math.abs(c.max)) > 127,
        )
      )
        reject("Invalid HDR gain map factors.");
      const a = probeJpeg(base.encoded),
        b = probeJpeg(gain.encoded);
      if (
        !a ||
        !b ||
        !a.width ||
        !a.height ||
        !b.width ||
        !b.height ||
        a.width * a.height * (sampleType === "float" ? 20 : 12) +
          b.width * b.height * 4 >
          budget
      )
        reject("Invalid JPEG dimensions or decoded-byte budget exceeded.");
      const { width, height } = a;
      if (Math.abs(width / height / (b.width / b.height) - 1) > 0.01)
        reject("Gain map aspect ratio mismatch.");
      const { matrix: baseGamut, transfer } = colorProfile(base.icc);
      const lut = transferTable(transfer);
      const working =
        metadata.useBase || !gain.icc.length
          ? baseGamut
          : colorProfile(gain.icc).matrix;
      const inputMatrix = convert(baseGamut, working),
        outputMatrix = convert(working, srgbToD50);
      const displayMatrix =
        transfer === 18 ? convert(baseGamut, srgbToD50) : null;
      const full = await options.decodeJpeg(base.encoded),
        map = await options.decodeJpeg(gain.encoded);
      for (const [expected, actual] of [
        [a, full],
        [b, map],
      ] as const)
        if (
          actual.width !== expected.width ||
          actual.height !== expected.height ||
          !(actual.data instanceof Uint8Array) ||
          actual.data.length !== expected.width * expected.height * 4
        )
          reject("JPEG decoder returned inconsistent texels.");
      const span = alternateHeadroom - baseHeadroom;
      const weight =
        span === 0
          ? 0
          : Math.sign(span) *
            Math.min(1, Math.max(0, (Math.log2(boost) - baseHeadroom) / span));
      const pixels =
          sampleType === "float"
            ? new Float32Array(width * height * 4)
            : new Uint16Array(width * height * 4),
        rgb = [0, 0, 0],
        tmp = [0, 0, 0];
      for (let y = 0; y < height; y++) {
        const gy = Math.max(0, ((y + 0.5) * b.height) / height - 0.5),
          y0 = Math.floor(gy),
          y1 = Math.min(y0 + 1, b.height - 1),
          fy = gy - y0;
        for (let x = 0; x < width; x++) {
          const gx = Math.max(0, ((x + 0.5) * b.width) / width - 0.5),
            x0 = Math.floor(gx),
            x1 = Math.min(x0 + 1, b.width - 1),
            fx = gx - x0;
          const source = (y * width + x) * 4,
            dest = ((height - 1 - y) * width + x) * 4;
          for (let c = 0; c < 3; c++) rgb[c] = lut[full.data[source + c]];
          if (displayMatrix) {
            apply(displayMatrix, rgb, tmp);
            const luma = Math.max(
              0,
              0.2126 * tmp[0] + 0.7152 * tmp[1] + 0.0722 * tmp[2],
            );
            const ootf = (1000 / 203) * luma ** 0.2;
            for (let c = 0; c < 3; c++) rgb[c] *= ootf;
          }
          apply(inputMatrix, rgb, tmp);
          for (let c = 0; c < 3; c++) {
            const top =
              (1 - fx) * map.data[4 * (y0 * b.width + x0) + c] +
              fx * map.data[4 * (y0 * b.width + x1) + c];
            const bottom =
              (1 - fx) * map.data[4 * (y1 * b.width + x0) + c] +
              fx * map.data[4 * (y1 * b.width + x1) + c];
            const value = ((1 - fy) * top + fy * bottom) / 255,
              ch = channels[c] ?? channels[0];
            const stops = ch.min + (ch.max - ch.min) * value ** (1 / ch.gamma);
            if (weight !== 0)
              tmp[c] =
                (tmp[c] + ch.baseOffset) * 2 ** (weight * stops) -
                ch.alternateOffset;
          }
          apply(outputMatrix, tmp, rgb);
          for (let c = 0; c < 3; c++) {
            const value = Math.min(65504, Math.max(0, rgb[c]));
            pixels[dest + c] =
              sampleType === "float" ? value : encodeFloat16(value);
          }
          pixels[dest + 3] = sampleType === "float" ? 1 : 0x3c00;
        }
      }
      return pixels instanceof Float32Array
        ? {
            width,
            height,
            format: "rgba32float",
            colorSpace: "linear",
            data: pixels,
          }
        : {
            width,
            height,
            format: "rgba16float",
            colorSpace: "linear",
            data: new Uint8Array(pixels.buffer),
          };
    },
    async load(response) {
      return loader.parse(
        await readBoundedBytes(response, maximum, () =>
          reject("Ultra HDR file exceeds maximumBytes."),
        ),
      );
    },
  };
  return loader;
}
