import { boundBody, collectBody } from "./bounded-body.js";
import { decodeExrPiz, encodeExrPiz } from "./exr-piz.js";
import { decodeFloat16, encodeFloat16, FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";

/** Inclusive OpenEXR pixel bounds, retaining the source coordinate origin. */
export type ExrWindow = readonly [number, number, number, number];
/** Supported export compression modes. PIZ uses up to 32 scanlines, ZIP 16, and RLE and ZIPS one. */
export type ExrCompression = "none" | "rle" | "zips" | "zip" | "piz";
/** Linear channel values in bottom-row-first RGBA order. Alpha is preserved as stored. */
export interface ExrImage {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  readonly colorSpace: "linear";
  readonly dataWindow: ExrWindow;
  readonly displayWindow: ExrWindow;
}
/** File byte limit, decoded working storage limit and optional layer name (e.g. "beauty"). */
export interface ExrLoaderOptions {
  readonly maximumBytes?: number;
  readonly maximumDecodedBytes?: number;
  readonly layer?: string;
}
/** Output storage type, compression, and independent limits for output and block working storage. */
export interface ExrExportOptions {
  readonly sampleType?: "half" | "float";
  readonly compression?: ExrCompression;
  readonly maximumBytes?: number;
  readonly maximumWorkingBytes?: number;
}
const magic = 20000630;
const codecs = { none: 0, rle: 1, zips: 2, zip: 3, piz: 4 } as const;
function reject(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "exr" },
  });
}
function limit(value: number | undefined) {
  const n = value ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(n) || n < 1)
    throw new RangeError("Invalid OpenEXR byte limit.");
  return n;
}
function bounded(n: number, maximum: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > maximum)
    reject("OpenEXR storage exceeds its byte limit.");
}
function windowValue(view: DataView, at: number): ExrWindow {
  const box = [0, 1, 2, 3].map((i) => view.getInt32(at + 4 * i, true)) as [
    number,
    number,
    number,
    number,
  ];
  if (box[2] < box[0] || box[3] < box[1]) reject("Invalid OpenEXR window.");
  return box;
}
interface Channel {
  type: number;
  size: number;
  component: number;
  perceptuallyLinear: boolean;
}
function parseHeader(bytes: Uint8Array, layer: string, working: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 9 || view.getUint32(0, true) !== magic)
    reject("Invalid OpenEXR signature.");
  const version = view.getUint32(4, true);
  if ((version & ~0x600) !== 2)
    reject("Expected a single-part OpenEXR version 2 image.");
  const nameLimit = version & 0x400 ? 255 : 31;
  let at = 8;
  function string(end: number) {
    const begin = at;
    while (at < end && bytes[at] !== 0 && at - begin <= nameLimit) at++;
    if (at >= end || at - begin > nameLimit)
      reject("Unterminated or oversized OpenEXR name.");
    const s = String.fromCharCode(...bytes.subarray(begin, at));
    at++;
    return s;
  }
  const fields = new Map<string, { type: string; at: number; size: number }>();
  const headerLimit = Math.min(1024 * 1024, bytes.length, working);
  while (true) {
    const name = string(headerLimit);
    if (!name) break;
    const type = string(headerLimit);
    if (
      !type ||
      at + 4 > headerLimit ||
      fields.has(name) ||
      fields.size >= 4096
    )
      reject("Invalid or duplicate OpenEXR attribute.");
    const size = view.getUint32(at, true);
    at += 4;
    if (size > headerLimit - at)
      reject("Truncated or oversized OpenEXR attribute.");
    fields.set(name, { type, at, size });
    at += size;
  }
  const table = at;
  function field(name: string, type: string, n?: number) {
    const f = fields.get(name);
    if (!f || f.type !== type || (n !== undefined && f.size !== n))
      reject("Missing or invalid OpenEXR " + name + " attribute.");
    return f;
  }
  const compression = bytes[field("compression", "compression", 1).at];
  if (compression > 7) reject("Unsupported OpenEXR compression.");
  if (bytes[field("lineOrder", "lineOrder", 1).at] > 2)
    reject("Invalid OpenEXR line order.");
  const dataWindow = windowValue(view, field("dataWindow", "box2i", 16).at),
    displayWindow = windowValue(view, field("displayWindow", "box2i", 16).at);
  const list = field("channels", "chlist");
  at = list.at;
  const end = at + list.size;
  const channels: Channel[] = [];
  const names = new Set<string>();
  const prefix = layer ? layer + "." : "";
  for (;;) {
    const name = string(end);
    if (!name) break;
    if (channels.length >= 256 || names.has(name) || at + 16 > end)
      reject("Invalid OpenEXR channel list.");
    names.add(name);
    const type = view.getInt32(at, true);
    if (
      type < 0 ||
      type > 2 ||
      view.getInt32(at + 8, true) !== 1 ||
      view.getInt32(at + 12, true) !== 1
    )
      reject("Unsupported OpenEXR channel type or sampling.");
    const perceptuallyLinear = bytes[at + 4] !== 0;
    at += 16;
    let component = -1;
    for (const [i, key] of ["R", "G", "B", "A", "Y"].entries())
      if (name === prefix + key) component = i;
    if (component >= 0 && type === 0)
      reject("Expected half or float OpenEXR color channels.");
    channels.push({
      type,
      size: type === 1 ? 2 : 4,
      component,
      perceptuallyLinear,
    });
  }
  if (at !== end) reject("Trailing bytes in OpenEXR channel list.");
  const has = (key: string) => names.has(prefix + key);
  const rgb = has("R") || has("G") || has("B");
  if (!rgb && !has("Y")) reject("OpenEXR layer needs RGB or luminance.");
  if (rgb) for (const c of channels) if (c.component === 4) c.component = -1;
  let tiles;
  if (version & 0x200) {
    const desc = field("tiles", "tiledesc", 9).at;
    const width = view.getUint32(desc, true),
      height = view.getUint32(desc + 4, true),
      mode = bytes[desc + 8];
    if (!width || !height || (mode & ~0x11) !== 0)
      reject("Unsupported OpenEXR tile description.");
    tiles = { width, height, mipmapped: !!(mode & 1), roundUp: !!(mode & 16) };
  }
  return {
    channels,
    dataWindow,
    displayWindow,
    compression,
    table,
    view,
    tiles,
  };
}
async function inflateBlock(
  packed: Uint8Array,
  expected: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined")
    reject("Compressed OpenEXR requires DecompressionStream.");
  const reader = new Response(packed.slice().buffer)
    .body!.pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const decoded = new Uint8Array(expected);
  let at = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > expected - at)
        reject("Oversized OpenEXR inflated block.");
      decoded.set(chunk.value, at);
      at += chunk.value.length;
    }
  } catch (error) {
    await reader.cancel(error).catch(() => {});
    reject("Invalid compressed OpenEXR block.");
  } finally {
    reader.releaseLock();
  }
  if (at !== expected) reject("Truncated OpenEXR inflated block.");
  return decoded;
}
/** PXR24 predicts successive channel words and stores their differences in high-to-low byte planes. */
async function decodePxr24(
  packed: Uint8Array,
  width: number,
  rows: number,
  channels: readonly Channel[],
  rawSize: number,
) {
  const bytesPerPixel = channels.reduce(
    (sum, c) => sum + (c.type === 2 ? 3 : c.size),
    0,
  );
  const predicted = await inflateBlock(packed, width * rows * bytesPerPixel);
  const result = new Uint8Array(rawSize);
  const view = new DataView(result.buffer);
  let input = 0,
    output = 0;
  for (let row = 0; row < rows; row++) {
    for (const channel of channels) {
      const planes = channel.type === 2 ? 3 : channel.size;
      let pixel = 0;
      for (let x = 0; x < width; x++) {
        let difference = 0;
        for (let plane = 0; plane < planes; plane++) {
          difference = (difference << 8) | predicted[input + plane * width + x];
        }
        // FLOAT preserves the high 24 bits. UINT and HALF preserve every bit.
        pixel =
          (pixel + (channel.type === 2 ? difference << 8 : difference)) >>> 0;
        if (channel.size === 2) view.setUint16(output, pixel, true);
        else view.setUint32(output, pixel, true);
        output += channel.size;
      }
      input += width * planes;
    }
  }
  return result;
}

/** B44 stores channels separately and codes HALF samples in 4 by 4 tiles. */
function decodeB44(
  packed: Uint8Array,
  width: number,
  rows: number,
  channels: readonly Channel[],
  rowSize: number,
  flatBlocks: boolean,
) {
  const result = new Uint8Array(rowSize * rows);
  const view = new DataView(result.buffer);
  const block = new Uint16Array(16);
  let input = 0,
    channelOffset = 0;
  for (const channel of channels) {
    const lineBytes = width * channel.size;
    if (channel.type !== 1) {
      if (lineBytes * rows > packed.length - input)
        reject("Truncated OpenEXR B44 channel.");
      for (let y = 0; y < rows; y++) {
        result.set(
          packed.subarray(input, input + lineBytes),
          y * rowSize + channelOffset,
        );
        input += lineBytes;
      }
    } else {
      for (let y = 0; y < rows; y += 4) {
        for (let x = 0; x < width; x += 4) {
          if (input + 3 > packed.length) reject("Truncated OpenEXR B44 tile.");
          block[0] = (packed[input] << 8) | packed[input + 1];
          const shift = packed[input + 2] >>> 2;
          if (shift >= 13 && flatBlocks) {
            block.fill(block[0]);
            input += 3;
          } else {
            if (shift >= 13 || input + 14 > packed.length)
              reject("Invalid OpenEXR B44 tile.");
            // After the six shift bits come fifteen six-bit biased differences.
            // Walk down the first column, then predict each column from its left neighbor.
            for (let i = 1; i < 16; i++) {
              const bit = 6 * i,
                byte = input + 2 + (bit >>> 3);
              const delta =
                (((packed[byte] << 8) | packed[byte + 1]) >>>
                  (10 - (bit & 7))) &
                63;
              const index = (i % 4) * 4 + (i >>> 2);
              block[index] =
                block[index - (i < 4 ? 4 : 1)] + ((delta - 32) << shift);
            }
            input += 14;
          }
          for (let dy = 0; dy < Math.min(4, rows - y); dy++) {
            for (let dx = 0; dx < Math.min(4, width - x); dx++) {
              const word = block[dy * 4 + dx];
              let half = word & 0x8000 ? word & 0x7fff : ~word & 0xffff;
              if (channel.perceptuallyLinear) {
                const value = decodeFloat16(half);
                half =
                  value > 0 && Number.isFinite(value)
                    ? encodeFloat16(8 * Math.log(value))
                    : 0;
              }
              view.setUint16(
                (y + dy) * rowSize + channelOffset + 2 * (x + dx),
                half,
                true,
              );
            }
          }
        }
      }
    }
    channelOffset += lineBytes;
  }
  if (input !== packed.length) reject("Trailing bytes in OpenEXR B44 block.");
  return result;
}

function unfilter(decoded: Uint8Array) {
  const expected = decoded.length;
  for (let i = 1; i < decoded.length; i++)
    decoded[i] = (decoded[i - 1] + decoded[i] - 128) & 255;
  const raw = new Uint8Array(expected),
    odd = Math.ceil(expected / 2);
  for (let i = 0; i < expected; i++)
    raw[i] = decoded[(i >> 1) + (i % 2 ? odd : 0)];
  return raw;
}

function decodeRle(packed: Uint8Array, expected: number) {
  const filtered = new Uint8Array(expected);
  let src = 0,
    dst = 0;
  while (src < packed.length) {
    const header = packed[src++];
    const literal = header >= 128;
    const count = literal ? 256 - header : header + 1;
    if (count > expected - dst || (literal ? count : 1) > packed.length - src)
      reject("Invalid OpenEXR RLE packet length.");
    if (literal) {
      filtered.set(packed.subarray(src, src + count), dst);
      src += count;
    } else filtered.fill(packed[src++], dst, dst + count);
    dst += count;
  }
  if (dst !== expected) reject("Truncated OpenEXR RLE scanline.");
  return unfilter(filtered);
}

/** Reads the full-resolution image of one scanline or tiled part as bottom-row-first linear RGBA. */
export function createExrLoader(
  options: ExrLoaderOptions = {},
): AssetLoader<ExrImage> {
  const max = limit(options.maximumBytes),
    working = limit(options.maximumDecodedBytes),
    layer = options.layer ?? "";
  return {
    name: "exr",
    async load(response) {
      const bytes = new Uint8Array(
        response.body
          ? await collectBody(boundBody(response.body, (n) => bounded(n, max)))
          : await response.arrayBuffer(),
      );
      bounded(bytes.length, max);
      const {
        channels,
        dataWindow,
        displayWindow,
        compression,
        table,
        view,
        tiles,
      } = parseHeader(bytes, layer, working);
      const [x0, y0, x1, y1] = dataWindow,
        width = x1 - x0 + 1,
        height = y1 - y0 + 1;
      const lines =
        tiles?.height ??
        (compression === 4 || compression >= 6
          ? 32
          : compression === 3 || compression === 5
            ? 16
            : 1);
      const blockWidth = tiles?.width ?? width,
        pixelBytes = channels.reduce((n, c) => n + c.size, 0);
      const levels = [];
      let count = 0,
        levelWidth = width,
        levelHeight = height;
      for (;;) {
        const columns = Math.ceil(levelWidth / blockWidth);
        levels.push({
          width: levelWidth,
          height: levelHeight,
          columns,
          first: count,
        });
        count += columns * Math.ceil(levelHeight / lines);
        if (!tiles?.mipmapped || (levelWidth === 1 && levelHeight === 1)) break;
        const round = tiles.roundUp ? Math.ceil : Math.floor;
        levelWidth = Math.max(1, round(levelWidth / 2));
        levelHeight = Math.max(1, round(levelHeight / 2));
      }
      const headerSize = tiles ? 20 : 8;
      const rawMax =
          Math.min(width, blockWidth) * pixelBytes * Math.min(height, lines),
        payload = table + 8 * count;
      if (payload > bytes.length) reject("Truncated OpenEXR offset table.");
      bounded(
        width * height * 16 +
          count * 9 +
          (compression ? rawMax * 4 : 0) +
          (compression === 4 ? 1024 * 1024 : 0),
        working,
      );
      const offsets = new Float64Array(count),
        seen = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        const offset = Number(view.getBigUint64(table + 8 * i, true));
        if (
          !Number.isSafeInteger(offset) ||
          offset < payload ||
          offset > bytes.length - headerSize
        )
          reject("Invalid OpenEXR chunk offset.");
        offsets[i] = offset;
      }
      offsets.sort();
      const data = new Float32Array(width * height * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = 1;
      for (let i = 0; i < count; i++) {
        const offset = offsets[i];
        const levelIndex = tiles ? view.getInt32(offset + 8, true) : 0;
        const level = levels[levelIndex];
        if (
          !level ||
          (tiles && levelIndex !== view.getInt32(offset + 12, true))
        )
          reject("Invalid OpenEXR tile level.");
        const x0Block = tiles ? view.getInt32(offset, true) * blockWidth : 0;
        const y = tiles
          ? view.getInt32(offset + 4, true) * lines
          : view.getInt32(offset, true) - y0;
        const index =
          level.first + (y / lines) * level.columns + x0Block / blockWidth;
        if (
          x0Block < 0 ||
          x0Block >= level.width ||
          y < 0 ||
          y >= level.height ||
          y % lines !== 0 ||
          seen[index]
        )
          reject("Duplicate or misaligned OpenEXR block.");
        seen[index] = 1;
        const columns = Math.min(blockWidth, level.width - x0Block),
          rows = Math.min(lines, level.height - y),
          rowSize = columns * pixelBytes,
          rawSize = rowSize * rows,
          size = view.getUint32(offset + headerSize - 4, true),
          start = offset + headerSize;
        if (
          start + size > (offsets[i + 1] ?? bytes.length) ||
          !size ||
          size > rawSize ||
          (!compression && size !== rawSize)
        )
          reject("Invalid or overlapping OpenEXR block payload.");
        if (levelIndex !== 0) continue;
        const packed = bytes.subarray(start, start + size);
        let raw: Uint8Array = packed;
        if (size !== rawSize) {
          switch (compression) {
            case 1:
              raw = decodeRle(packed, rawSize);
              break;
            case 4:
              raw = decodeExrPiz(
                packed,
                columns,
                rows,
                channels.map((c) => c.size),
                rawSize,
              );
              break;
            case 5:
              raw = await decodePxr24(packed, columns, rows, channels, rawSize);
              break;
            case 6:
            case 7:
              raw = decodeB44(
                packed,
                columns,
                rows,
                channels,
                rowSize,
                compression === 7,
              );
              break;
            default:
              raw = unfilter(await inflateBlock(packed, rawSize));
          }
        }
        const source = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        let at = 0;
        for (let row = 0; row < rows; row++) {
          const base = ((height - 1 - y - row) * width + x0Block) * 4;
          for (const c of channels) {
            if (c.component < 0) {
              at += columns * c.size;
              continue;
            }
            for (let x = 0; x < columns; x++) {
              const value =
                c.type === 1
                  ? decodeFloat16(source.getUint16(at, true))
                  : source.getFloat32(at, true);
              at += c.size;
              const dst = base + 4 * x;
              if (c.component === 4) {
                data[dst] = value;
                data[dst + 1] = value;
                data[dst + 2] = value;
              } else data[dst + c.component] = value;
            }
          }
        }
      }
      return {
        width,
        height,
        data,
        dataWindow,
        displayWindow,
        colorSpace: "linear",
      };
    },
  };
}

function makeHeader(
  dataWindow: ExrWindow,
  displayWindow: ExrWindow,
  type: number,
  compression: number,
) {
  const out: number[] = [];
  const text = (s: string) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    out.push(0);
  };
  const word = (n: number) => {
    out.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  };
  function attribute(
    name: string,
    kind: string,
    size: number,
    write: () => void,
  ) {
    text(name);
    text(kind);
    word(size);
    write();
  }
  word(magic);
  word(2);
  attribute("channels", "chlist", 4 * 18 + 1, () => {
    for (const name of ["A", "B", "G", "R"]) {
      text(name);
      word(type);
      word(0);
      word(1);
      word(1);
    }
    out.push(0);
  });
  attribute("compression", "compression", 1, () => out.push(compression));
  attribute("dataWindow", "box2i", 16, () => dataWindow.forEach(word));
  attribute("displayWindow", "box2i", 16, () => displayWindow.forEach(word));
  attribute("lineOrder", "lineOrder", 1, () => out.push(0));
  attribute("pixelAspectRatio", "float", 4, () => word(0x3f800000));
  attribute("screenWindowCenter", "v2f", 8, () => {
    word(0);
    word(0);
  });
  attribute("screenWindowWidth", "float", 4, () => word(0x3f800000));
  out.push(0);
  return Uint8Array.from(out);
}
function filter(raw: Uint8Array) {
  const filtered = new Uint8Array(raw.length),
    odd = Math.ceil(raw.length / 2);
  for (let i = 0; i < raw.length; i++)
    filtered[(i >> 1) + (i % 2 ? odd : 0)] = raw[i];
  for (let i = filtered.length - 1; i > 0; i--)
    filtered[i] = (filtered[i] - filtered[i - 1] + 128) & 255;
  return filtered;
}
// A signed negative header copies literal bytes. Nonnegative headers repeat
// one byte header+1 times. Save raw scanlines whenever packing would expand them.
function encodeRle(raw: Uint8Array) {
  const input = filter(raw),
    packed = new Uint8Array(raw.length);
  let src = 0,
    dst = 0;
  while (src < input.length) {
    const start = src++;
    while (
      src < input.length &&
      src - start < 128 &&
      input[src] === input[start]
    )
      src++;
    const run = src - start;
    if (run >= 3) {
      if (dst + 2 >= packed.length) return raw;
      packed[dst++] = run - 1;
      packed[dst++] = input[start];
    } else {
      while (
        src < input.length &&
        src - start < 128 &&
        !(input[src] === input[src + 1] && input[src] === input[src + 2])
      )
        src++;
      const count = src - start;
      if (dst + 1 + count >= packed.length) return raw;
      packed[dst++] = 256 - count;
      packed.set(input.subarray(start, src), dst);
      dst += count;
    }
  }
  return packed.subarray(0, dst);
}
async function deflateBlock(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof CompressionStream === "undefined")
    throw new Error("ZIP OpenEXR requires CompressionStream.");
  const filtered = filter(raw);
  const reader = new Response(filtered)
    .body!.pipeThrough(new CompressionStream("deflate"))
    .getReader();
  const packed = new Uint8Array(raw.length);
  let at = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length >= raw.length - at) {
        await reader.cancel();
        return raw;
      }
      packed.set(chunk.value, at);
      at += chunk.value.length;
    }
  } finally {
    reader.releaseLock();
  }
  return packed.subarray(0, at);
}
/** Exports bottom-row-first linear RGBA samples with all four channels and both pixel windows. */
export async function exportExr(
  image: Pick<ExrImage, "width" | "height" | "data"> &
    Partial<Pick<ExrImage, "dataWindow" | "displayWindow">>,
  options: ExrExportOptions = {},
): Promise<ArrayBuffer> {
  const { width, height, data } = image,
    type = options.sampleType ?? "half",
    compression = options.compression ?? "zip";
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !Number.isSafeInteger(height) ||
    height < 1 ||
    data.length !== width * height * 4
  )
    throw new RangeError("Invalid OpenEXR image dimensions or RGBA length.");
  if (
    (type !== "half" && type !== "float") ||
    !Object.hasOwn(codecs, compression)
  )
    throw new RangeError("Unsupported OpenEXR export encoding.");
  const dataWindow = image.dataWindow ?? [0, 0, width - 1, height - 1],
    displayWindow = image.displayWindow ?? dataWindow;
  for (const w of [dataWindow, displayWindow])
    if (
      w.length !== 4 ||
      w.some(
        (v) => !Number.isInteger(v) || v < -2147483648 || v > 2147483647,
      ) ||
      w[0] > w[2] ||
      w[1] > w[3]
    )
      throw new RangeError("Invalid OpenEXR output window.");
  if (
    dataWindow[2] - dataWindow[0] + 1 !== width ||
    dataWindow[3] - dataWindow[1] + 1 !== height
  )
    throw new RangeError(
      "OpenEXR data window does not match image dimensions.",
    );
  const code = codecs[compression],
    sample = type === "half" ? 2 : 4,
    lines = code === 4 ? 32 : code === 3 ? 16 : 1,
    count = Math.ceil(height / lines);
  const header = makeHeader(
    dataWindow,
    displayWindow,
    type === "half" ? 1 : 2,
    code,
  );
  const capacity = header.length + 16 * count + data.length * sample;
  bounded(capacity, limit(options.maximumBytes));
  bounded(
    (code ? capacity : 0) +
      (code === 4 ? 6 * 1024 * 1024 : 0) +
      (code ? 4 : 1) * width * Math.min(lines, height) * 4 * sample,
    limit(options.maximumWorkingBytes),
  );
  const out = new Uint8Array(capacity),
    view = new DataView(out.buffer);
  out.set(header);
  let cursor = header.length + 8 * count;
  for (let block = 0; block < count; block++) {
    const y = block * lines,
      rows = Math.min(lines, height - y);
    const raw = new Uint8Array(rows * width * 4 * sample),
      values = new DataView(raw.buffer);
    let at = 0;
    for (let row = 0; row < rows; row++) {
      const base = (height - 1 - y - row) * width * 4;
      for (const c of [3, 2, 1, 0])
        for (let x = 0; x < width; x++) {
          const v = data[base + 4 * x + c];
          if (sample === 2) {
            if (Number.isFinite(v) && Math.abs(v) > 65504)
              throw new RangeError(
                "Finite OpenEXR sample exceeds binary16 range; select float output.",
              );
            values.setUint16(at, encodeFloat16(v), true);
          } else values.setFloat32(at, v, true);
          at += sample;
        }
    }
    const packed =
      code === 4
        ? encodeExrPiz(raw, width, rows, [sample, sample, sample, sample])
        : code === 1
          ? encodeRle(raw)
          : code
            ? await deflateBlock(raw)
            : raw;
    view.setBigUint64(header.length + 8 * block, BigInt(cursor), true);
    view.setInt32(cursor, dataWindow[1] + y, true);
    view.setUint32(cursor + 4, packed.length, true);
    out.set(packed, cursor + 8);
    cursor += 8 + packed.length;
  }
  return cursor === capacity ? out.buffer : out.buffer.slice(0, cursor);
}
