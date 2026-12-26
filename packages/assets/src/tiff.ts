import {
  DEFAULT_MAXIMUM_DECODED_BYTES,
  createTextureLoader,
  type TextureLoaderOptions,
  type TexelDecodeLike,
} from "./texture.js";
import { decodeTiffFax } from "./tiff-fax.js";
import { oldTiffJpegBlocks, oldTiffInterchange } from "./tiff-old-jpeg.js";
import { decodeTiffThunder } from "./tiff-thunder.js";
import { decodeTiffJpeg, tiffJpegColorTransform } from "./tiff-jpeg.js";
import { tiffFloatByte, undoTiffFloatPredictor } from "./tiff-float.js";
import { unpackTiffStrip } from "./tiff-strip.js";

/** Sampling, orientation and decoded image limits for a classic TIFF texture. */
export interface TiffTextureOptions extends Omit<
  TextureLoaderOptions,
  "probe" | "decode" | "requireProbe" | "maximumWorkingBytes"
> {
  /** JPEG decoder for grayscale and YCbCr strips or tiles (compression 6 or 7). */
  readonly decodeJpeg?: TexelDecodeLike;
  /**
   * Maximum combined bytes for a floating-point predictor row and a planar
   * associated-alpha block. Defaults to 64 MiB. Decoded RGBA8 and raw block
   * storage remain subject to the separate maximumDecodedBytes policy.
   */
  readonly maximumFloatScratchBytes?: number;
}

function directory(encoded: ArrayBuffer) {
  const view = new DataView(encoded);
  if (encoded.byteLength < 8)
    throw new RangeError("Invalid classic TIFF header.");
  const marker = view.getUint16(0),
    little = marker === 0x4949;
  if ((!little && marker !== 0x4d4d) || view.getUint16(2, little) !== 42)
    throw new RangeError("Invalid classic TIFF header.");
  const offset = view.getUint32(4, little);
  if (offset + 2 > encoded.byteLength)
    throw new RangeError("Truncated TIFF directory.");
  const count = view.getUint16(offset, little);
  if (offset + 2 + 12 * count + 4 > encoded.byteLength)
    throw new RangeError("Truncated TIFF directory.");
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const p = offset + 2 + 12 * i;
    tags.set(view.getUint16(p, little), p);
  }
  function field(tag: number) {
    const p = tags.get(tag);
    if (p === undefined) return undefined;
    const type = view.getUint16(p + 2, little),
      size =
        type === 3
          ? 2
          : type === 4
            ? 4
            : type === 5 && (tag === 529 || tag === 532)
              ? 8
              : type === 1 || (type === 7 && tag === 347)
                ? 1
                : 0,
      n = view.getUint32(p + 4, little);
    if (!size || !n) throw new RangeError("Invalid TIFF field type or count.");
    const base = n * size <= 4 ? p + 8 : view.getUint32(p + 8, little);
    if (base + n * size > encoded.byteLength)
      throw new RangeError("Truncated TIFF field.");
    return {
      count: n,
      bytes: new Uint8Array(encoded, base, n * size),
      at: (i: number) =>
        size === 1
          ? view.getUint8(base + i)
          : size === 2
            ? view.getUint16(base + 2 * i, little)
            : size === 8
              ? view.getUint32(base + 8 * i, little) /
                view.getUint32(base + 8 * i + 4, little)
              : view.getUint32(base + 4 * i, little),
    };
  }
  const scalar = (tag: number, fallback: number) =>
    field(tag)?.at(0) ?? fallback;
  const w = scalar(256, 0),
    h = scalar(257, 0),
    orientation = scalar(274, 1);
  if (!w || !h || orientation < 1 || orientation > 8)
    throw new RangeError("Invalid TIFF dimensions or orientation.");
  return {
    w,
    h,
    width: orientation >= 5 ? h : w,
    height: orientation >= 5 ? w : h,
    orientation,
    field,
    scalar,
    little,
  };
}

async function decode(
  encoded: ArrayBuffer,
  limit: number,
  floatScratch: number,
  jpegDecoder?: TexelDecodeLike,
  srgbOutput = false,
) {
  const { w, h, width, height, orientation, field, scalar, little } =
    directory(encoded);
  const compression = scalar(259, 1),
    photometric = scalar(262, 0),
    samples = scalar(277, 1),
    planar = scalar(284, 1);
  const bytes = new Uint8Array(encoded);
  const interchange =
    compression === 6 ? oldTiffInterchange(bytes, field, samples) : undefined;
  const whole = interchange?.complete;
  const bitsInfo = field(258),
    bits = bitsInfo?.at(0) ?? 1,
    tiled = !whole && field(324) !== undefined,
    columns = tiled ? scalar(322, 0) : w,
    rows = whole ? h : tiled ? scalar(323, 0) : scalar(278, h),
    predictor = scalar(317, 1);
  const formats = field(339);
  const format = formats?.at(0) ?? 1;
  const floating = format === 3 && bits === 32;
  const palette = field(320),
    offsets = whole
      ? { count: 1, at: () => whole.byteOffset }
      : field(tiled ? 324 : 273),
    sizes = whole
      ? { count: 1, at: () => whole.byteLength }
      : field(tiled ? 325 : 279),
    extra = field(338)?.at(0);
  const fax = compression === 2 || compression === 3 || compression === 4;
  const fillOrder = scalar(266, 1);
  if (fax && (bits !== 1 || samples !== 1 || photometric > 1))
    throw new RangeError("TIFF fax requires bilevel pixels.");
  const thunder = compression === 32809;
  if (thunder && (bits !== 4 || samples !== 1 || photometric > 1))
    throw new RangeError("TIFF ThunderScan requires four-bit grayscale.");
  const jpeg = compression === 6 || compression === 7;
  if (
    jpeg &&
    (!jpegDecoder ||
      planar !== 1 ||
      bits !== 8 ||
      predictor !== 1 ||
      !(
        (photometric === 1 && samples === 1) ||
        (photometric === 6 && samples === 3)
      ))
  )
    throw new RangeError(
      "JPEG TIFF requires a JPEG decoder and grayscale or YCbCr samples.",
    );
  function calibrationValues(tag: number, count: number) {
    const values = field(tag);
    if (!values) return;
    if (values.count !== count)
      throw new RangeError("Invalid TIFF JPEG calibration tag count.");
    return Array.from({ length: count }, (_, i) => values.at(i));
  }
  const jpegColor =
    jpeg && photometric === 6
      ? tiffJpegColorTransform(
          calibrationValues(529, 3),
          calibrationValues(532, 6),
        )
      : undefined;
  const sharedTables = compression === 7 ? field(347)?.bytes : undefined;
  const layout =
    photometric === 5 ? 4 : photometric === 2 || photometric === 6 ? 3 : 1;
  if (
    (![0, 1, 2, 3, 5].includes(photometric) && !(jpeg && photometric === 6)) ||
    (photometric === 5 && scalar(332, 1) !== 1) ||
    ![1, 2].includes(planar) ||
    (floating
      ? ![0, 1, 2].includes(photometric)
      : format !== 1 || ![1, 2, 4, 8, 16].includes(bits)) ||
    samples < layout ||
    samples > layout + 1 ||
    !rows ||
    !columns ||
    !(floating
      ? predictor === 1 || predictor === 3
      : predictor === 1 || predictor === 2) ||
    (predictor === 2 && bits < 8) ||
    (fillOrder !== 1 && !(fax && fillOrder === 2))
  )
    throw new RangeError("Unsupported TIFF pixel layout.");
  if (
    formats &&
    ((formats.count !== 1 && formats.count !== samples) ||
      Array.from({ length: formats.count }, (_, i) => formats.at(i)).some(
        (v) => v !== format,
      ))
  )
    throw new RangeError("Mixed TIFF sample formats.");
  if (
    bitsInfo &&
    ((bitsInfo.count !== 1 && bitsInfo.count !== samples) ||
      Array.from({ length: Math.min(samples, bitsInfo.count) }, (_, i) =>
        bitsInfo.at(i),
      ).some((v) => v !== bits))
  )
    throw new RangeError("Mixed TIFF sample precision.");
  if (photometric === 3 && palette?.count !== 3 * (1 << bits))
    throw new RangeError("Invalid TIFF palette.");
  const across = Math.ceil(w / columns),
    strips = across * Math.ceil(h / rows),
    planes = planar === 2 ? samples : 1,
    channels = planar === 2 ? 1 : samples;
  if (
    !offsets ||
    !sizes ||
    offsets.count !== strips * planes ||
    sizes.count !== offsets.count
  )
    throw new RangeError("Invalid TIFF strip directory.");
  const stride = Math.ceil((columns * bits * channels) / 8),
    max = 2 ** bits - 1;
  // Read the alpha plane first for each block. Keep only its visible samples.
  // Interleaved pixels can read alpha directly from the same source row.
  const associated = floating && extra === 1 && samples > layout;
  const blockWidth = Math.min(columns, w);
  const alphaPixels =
    associated && planar === 2 ? blockWidth * Math.min(rows, h) : 0;
  const scratch = alphaPixels * 4 + (predictor === 3 ? stride : 0);
  if (!Number.isSafeInteger(scratch) || scratch > floatScratch)
    throw new RangeError("TIFF exceeds maximumFloatScratchBytes.");
  const data = new Uint8Array(w * h * 4).fill(255);
  const alphaBlock = alphaPixels ? new Float32Array(alphaPixels) : undefined;
  const oldJpeg =
    compression === 6
      ? oldTiffJpegBlocks(bytes, field, samples, interchange)
      : undefined;
  // Blocks can share file bytes, and a tile can be padded far beyond the
  // image, so the budget covers all blocks together, not each one alone.
  let storage = limit * (floating ? Math.max(2.5, samples) : 2.5);
  let rowBuffer: Uint8Array | undefined;
  for (let i = 0; i < offsets.count; i++) {
    // Planar blocks are stored plane-major. Visit A,R,G,B (or A,Y) for
    // each block in turn so the same alpha scratch serves the whole image.
    const s = alphaBlock
      ? ((i + planes - 1) % planes) * strips + Math.floor(i / planes)
      : i;
    const base = offsets.at(s),
      size = sizes.at(s);
    if (base + size > bytes.length)
      throw new RangeError("TIFF strip exceeds file.");
    const x0 = (s % across) * columns,
      y0 = Math.floor((s % strips) / across) * rows,
      nrows = Math.min(rows, h - y0),
      plane = Math.floor(s / strips);
    const rawLength = stride * (tiled ? rows : nrows);
    // An edge tile can have much more padding than the visible image.
    if (rawLength > storage)
      throw new RangeError("TIFF blocks exceed decoded storage limit.");
    storage -= rawLength;
    const block = bytes.subarray(base, base + size);
    const blockRows = tiled ? rows : nrows;
    const raw = jpeg
      ? await decodeTiffJpeg(
          oldJpeg ? oldJpeg(block, columns, blockRows) : block,
          sharedTables,
          columns,
          blockRows,
          jpegDecoder!,
        )
      : fax
        ? decodeTiffFax(
            block,
            columns,
            blockRows,
            compression,
            fillOrder,
            compression === 3 ? scalar(292, 0) : scalar(293, 0),
          )
        : thunder
          ? decodeTiffThunder(block, columns, blockRows)
          : await unpackTiffStrip(block, compression, rawLength);
    if (predictor === 3) rowBuffer ??= new Uint8Array(stride);
    const decoded = rowBuffer ?? raw;
    const view = new DataView(
      decoded.buffer,
      decoded.byteOffset,
      decoded.byteLength,
    );
    const previous = new Uint32Array(channels);
    for (let y = 0; y < nrows; y++) {
      previous.fill(0);
      if (rowBuffer)
        undoTiffFloatPredictor(
          raw.subarray(y * stride, (y + 1) * stride),
          channels,
          little,
          rowBuffer,
        );
      const py = y0 + y;
      for (let x = 0; x < Math.min(columns, w - x0); x++) {
        const px = x0 + x;
        const dx = [2, 3, 6, 7].includes(orientation)
          ? width - 1 - (orientation >= 5 ? py : px)
          : orientation >= 5
            ? py
            : px;
        const dy = [3, 4, 7, 8].includes(orientation)
          ? height - 1 - (orientation >= 5 ? px : py)
          : orientation >= 5
            ? px
            : py;
        const dest = (dy * width + dx) * 4;
        if (jpeg) {
          const source = (y * columns + x) * 4;
          data.set(raw.subarray(source, source + 4), dest);
          jpegColor?.(data, dest);
          continue;
        }
        for (let k = 0; k < channels; k++) {
          const bit = (x * channels + k) * bits,
            off = (rowBuffer ? 0 : y * stride) + Math.floor(bit / 8),
            channel = planar === 2 ? plane : k;
          if (floating) {
            const sample = view.getFloat32(off, little);
            const pixel = y * blockWidth + x;
            if (channel === layout) {
              if (alphaBlock) alphaBlock[pixel] = sample;
              data[dest + 3] = tiffFloatByte(sample, false);
              continue;
            }
            const alpha = associated
              ? alphaBlock
                ? alphaBlock[pixel]
                : view.getFloat32(off + (layout - channel) * 4, little)
              : 1;
            const straight = alpha > 0 ? sample / alpha : 0;
            if (photometric === 2)
              data[dest + channel] = tiffFloatByte(straight, srgbOutput);
            else
              data.fill(
                tiffFloatByte(
                  photometric === 0 && alpha > 0 ? 1 - straight : straight,
                  false,
                ),
                dest,
                dest + 3,
              );
            continue;
          }
          let v =
            bits === 16
              ? view.getUint16(off, little)
              : (raw[off] >>> (8 - bits - (bit % 8))) & max;
          if (predictor === 2) {
            v = (previous[k] + v) & max;
            previous[k] = v;
          }
          const byte = Math.round((255 * v) / max);
          if (channel === layout) data[dest + 3] = byte;
          else if (photometric === 5) {
            if (channel < 3) data[dest + channel] = 255 - byte;
            else
              for (let c = 0; c < 3; c++)
                data[dest + c] = Math.round(
                  (data[dest + c] * (255 - byte)) / 255,
                );
          } else if (photometric === 2) data[dest + channel] = byte;
          else if (photometric === 3) {
            for (let c = 0; c < 3; c++)
              data[dest + c] = palette!.at(v + c * (1 << bits)) >>> 8;
          } else
            data.fill(photometric === 0 ? 255 - byte : byte, dest, dest + 3);
        }
      }
    }
  }
  if (!floating && extra === 1) {
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      for (let c = 0; c < 3; c++)
        data[i + c] = alpha
          ? Math.min(255, Math.round((data[i + c] * 255) / alpha))
          : 0;
    }
  }
  return { width, height, data };
}

/** Loads the first image in a tiled or stripped TIFF into top-left RGBA8 texels. */
export function createTiffTextureLoader(options: TiffTextureOptions = {}) {
  const limit = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_DECODED_BYTES;
  const floatScratch =
    options.maximumFloatScratchBytes ?? DEFAULT_MAXIMUM_DECODED_BYTES;
  if (!Number.isSafeInteger(floatScratch) || floatScratch < 0)
    throw new RangeError("Invalid TIFF maximumFloatScratchBytes.");
  const { decodeJpeg, colorSpace } = options;
  return createTextureLoader({
    name: "tiff",
    ...options,
    probe: directory,
    requireProbe: true,
    decode: (input) =>
      decode(input, limit, floatScratch, decodeJpeg, colorSpace === "srgb"),
  });
}
