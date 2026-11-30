import { readDeepChunk } from "./exr-deep.js";
import { decodeExrDwa } from "./exr-dwa.js";
import { inflateBlock, unfilter, decodeRle, rejectExr } from "./exr-block.js";
import { exrPlanes, planeRow, type ExrPlane } from "./exr-layout.js";
import { readBoundedBytes } from "./bounded-body.js";
import { decodeExrPiz, encodeExrPiz } from "./exr-piz.js";
import { decodeFloat16, encodeFloat16 } from "@fourjs/core";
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
  /** Zero-based part index, defaulting to the first image. */
  readonly part?: number;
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
function limit(value: number | undefined) {
  const n = value ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(n) || n < 1)
    throw new RangeError("Invalid OpenEXR byte limit.");
  return n;
}
function bounded(n: number, maximum: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > maximum)
    rejectExr("OpenEXR storage exceeds its byte limit.");
}
function windowValue(view: DataView, at: number): ExrWindow {
  const box = [0, 1, 2, 3].map((i) => view.getInt32(at + 4 * i, true)) as [
    number,
    number,
    number,
    number,
  ];
  if (box[2] < box[0] || box[3] < box[1]) rejectExr("Invalid OpenEXR window.");
  return box;
}
interface Channel {
  name: string;
  type: number;
  size: number;
  component: number;
  xSampling: number;
  ySampling: number;
  perceptuallyLinear: boolean;
}
/** Solves the white point's barycentric coordinates in the primary triangle,
 * then scales by each primary's y coordinate to obtain its luminance weight. */
function chromaWeights(view: DataView, at: number) {
  const xy = Array.from({ length: 8 }, (_, i) =>
    view.getFloat32(at + 4 * i, true),
  );
  const [rx, ry, gx, gy, bx, by, wx, wy] = xy;
  const area = (rx - bx) * (gy - by) - (ry - by) * (gx - bx);
  const r = ((wx - bx) * (gy - by) - (wy - by) * (gx - bx)) / area;
  const g = ((rx - bx) * (wy - by) - (ry - by) * (wx - bx)) / area;
  const weights = [
    (r * ry) / wy,
    (g * gy) / wy,
    ((1 - r - g) * by) / wy,
  ] as const;
  if (!weights.every(Number.isFinite) || weights[1] === 0)
    rejectExr("Invalid OpenEXR chromaticities for luminance reconstruction.");
  return weights;
}
function parseHeader(
  bytes: Uint8Array,
  layer: string,
  working: number,
  part: number,
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 9 || view.getUint32(0, true) !== magic)
    rejectExr("Invalid OpenEXR signature.");
  const version = view.getUint32(4, true);
  const multipart = !!(version & 0x1000);
  if ((version & ~(multipart ? 0x1c00 : 0xe00)) !== 2)
    rejectExr("Expected an OpenEXR version 2 image.");
  const nameLimit = version & 0x400 ? 255 : 31;
  let at = 8;
  function string(end: number) {
    const begin = at;
    while (at < end && bytes[at] !== 0 && at - begin <= nameLimit) at++;
    if (at >= end || at - begin > nameLimit)
      rejectExr("Unterminated or oversized OpenEXR name.");
    const s = String.fromCharCode(...bytes.subarray(begin, at));
    at++;
    return s;
  }
  type Fields = Map<string, { type: string; at: number; size: number }>;
  let fields: Fields = new Map();
  let selected: Fields | undefined;
  const partEnds: number[] = [];
  let partChunks = 0,
    totalChunks = 0;
  const headerLimit = Math.min(1024 * 1024, bytes.length, working);
  for (let current = 0; ; current++) {
    fields = new Map();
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
        rejectExr("Invalid or duplicate OpenEXR attribute.");
      const size = view.getUint32(at, true);
      at += 4;
      if (size > headerLimit - at)
        rejectExr("Truncated or oversized OpenEXR attribute.");
      fields.set(name, { type, at, size });
      at += size;
    }
    if (current === part) selected = fields;
    if (!multipart) break;
    const count = view.getInt32(field("chunkCount", "int", 4).at, true);
    if (count < 1 || totalChunks + count > Math.floor(bytes.length / 8))
      rejectExr("Invalid OpenEXR part chunk count.");
    if (current === part) partChunks = count;
    totalChunks += count;
    partEnds.push(totalChunks);
    if (at >= headerLimit) rejectExr("Truncated OpenEXR multipart headers.");
    if (!bytes[at]) {
      at++;
      break;
    }
  }
  if (!selected) rejectExr("OpenEXR part index out of range.");
  fields = selected;
  const table = at;
  function field(name: string, type: string, n?: number) {
    const f = fields.get(name);
    if (!f || f.type !== type || (n !== undefined && f.size !== n))
      rejectExr("Missing or invalid OpenEXR " + name + " attribute.");
    return f;
  }
  let tiled = !!(version & 0x200),
    deep = false;
  if (multipart || version & 0x800) {
    const type = field("type", "string");
    if (type.size > 32) rejectExr("Unsupported OpenEXR part type.");
    const storage = String.fromCharCode(
      ...bytes.subarray(type.at, type.at + type.size),
    );
    deep = storage === "deepscanline" || storage === "deeptile";
    if (!deep && storage !== "scanlineimage" && storage !== "tiledimage")
      rejectExr("Unsupported OpenEXR part type.");
    if (deep) {
      if (
        !(version & 0x800) ||
        version & 0x200 ||
        view.getInt32(field("version", "int", 4).at, true) !== 1
      )
        rejectExr("Invalid OpenEXR deep version or flags.");
      if (!multipart)
        partChunks = view.getInt32(field("chunkCount", "int", 4).at, true);
    } else if (!multipart) rejectExr("Invalid OpenEXR deep part type.");
    tiled = storage === "tiledimage" || storage === "deeptile";
  }
  const compression = bytes[field("compression", "compression", 1).at];
  if (deep && compression > 2)
    rejectExr("Unsupported OpenEXR deep compression.");
  if (compression > 9) rejectExr("Unsupported OpenEXR compression.");
  if (bytes[field("lineOrder", "lineOrder", 1).at] > 2)
    rejectExr("Invalid OpenEXR line order.");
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
      rejectExr("Invalid OpenEXR channel list.");
    names.add(name);
    const type = view.getInt32(at, true);
    const xSampling = view.getInt32(at + 8, true),
      ySampling = view.getInt32(at + 12, true);
    if (
      type < 0 ||
      type > 2 ||
      xSampling < 1 ||
      ySampling < 1 ||
      dataWindow[0] % xSampling ||
      dataWindow[1] % ySampling ||
      (dataWindow[2] - dataWindow[0] + 1) % xSampling ||
      (dataWindow[3] - dataWindow[1] + 1) % ySampling ||
      ((tiled || deep) && (xSampling !== 1 || ySampling !== 1))
    )
      rejectExr("Unsupported OpenEXR channel type or sampling.");
    const perceptuallyLinear = bytes[at + 4] !== 0;
    at += 16;
    let component = -1;
    for (const [i, key] of ["R", "G", "B", "A", "Y", "RY", "BY"].entries())
      if (name === prefix + key) component = i;
    if (component >= 0 && type === 0)
      rejectExr("Expected half or float OpenEXR color channels.");
    channels.push({
      name,
      type,
      size: type === 1 ? 2 : 4,
      component,
      xSampling,
      ySampling,
      perceptuallyLinear,
    });
  }
  if (at !== end) rejectExr("Trailing bytes in OpenEXR channel list.");
  const has = (key: string) => names.has(prefix + key);
  const rgb = has("R") || has("G") || has("B");
  if (!rgb && !has("Y")) rejectExr("OpenEXR layer needs RGB or luminance.");
  const chroma =
    !rgb && has("RY") && has("BY")
      ? fields.has("chromaticities")
        ? chromaWeights(view, field("chromaticities", "chromaticities", 32).at)
        : ([0.2126, 0.7152, 0.0722] as const)
      : undefined;
  for (const c of channels) {
    if (chroma && c.component >= 4) c.component -= 4;
    else if (c.component > 4 || (rgb && c.component === 4)) c.component = -1;
  }
  let tiles;
  if (tiled) {
    const desc = field("tiles", "tiledesc", 9).at;
    const width = view.getUint32(desc, true),
      height = view.getUint32(desc + 4, true),
      mode = bytes[desc + 8];
    if (!width || !height || (mode & ~0x11) !== 0)
      rejectExr("Unsupported OpenEXR tile description.");
    tiles = { width, height, mipmapped: !!(mode & 1), roundUp: !!(mode & 16) };
  }
  return {
    channels,
    dataWindow,
    displayWindow,
    compression,
    table,
    deep,
    multipart,
    totalChunks,
    partEnds,
    partChunks,
    view,
    tiles,
    chroma,
  };
}
/** PXR24 predicts successive channel words and stores their differences in high-to-low byte planes. */
async function decodePxr24(
  packed: Uint8Array,
  planes: readonly ExrPlane[],
  rows: number,
  blockY: number,
  channels: readonly Channel[],
  rawSize: number,
) {
  const predictedSize = planes.reduce(
    (sum, p, i) =>
      sum + p.width * p.rows * (channels[i].type === 2 ? 3 : p.size),
    0,
  );
  const predicted = await inflateBlock(packed, predictedSize);
  const result = new Uint8Array(rawSize);
  const view = new DataView(result.buffer);
  let input = 0,
    output = 0;
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < channels.length; i++) {
      const channel = channels[i],
        width = planes[i].width;
      if ((blockY + row) % channel.ySampling) continue;
      const bytePlanes = channel.type === 2 ? 3 : channel.size;
      let pixel = 0;
      for (let x = 0; x < width; x++) {
        let difference = 0;
        for (let plane = 0; plane < bytePlanes; plane++) {
          difference = (difference << 8) | predicted[input + plane * width + x];
        }
        // FLOAT preserves the high 24 bits. UINT and HALF preserve every bit.
        pixel =
          (pixel + (channel.type === 2 ? difference << 8 : difference)) >>> 0;
        if (channel.size === 2) view.setUint16(output, pixel, true);
        else view.setUint32(output, pixel, true);
        output += channel.size;
      }
      input += width * bytePlanes;
    }
  }
  return result;
}

/** B44 stores channels separately and codes HALF samples in 4 by 4 tiles. */
function decodeB44(
  packed: Uint8Array,
  planes: readonly ExrPlane[],
  channels: readonly Channel[],
  rawSize: number,
  flatBlocks: boolean,
) {
  const result = new Uint8Array(rawSize),
    view = new DataView(result.buffer),
    block = new Uint16Array(16);
  let input = 0;
  for (let i = 0; i < channels.length; i++) {
    const channel = channels[i],
      plane = planes[i],
      { width, rows } = plane;
    const lineBytes = width * channel.size;
    if (channel.type !== 1) {
      if (lineBytes * rows > packed.length - input)
        rejectExr("Truncated OpenEXR B44 channel.");
      for (let y = 0; y < rows; y++) {
        result.set(
          packed.subarray(input, input + lineBytes),
          planeRow(plane, y),
        );
        input += lineBytes;
      }
    } else {
      for (let y = 0; y < rows; y += 4) {
        for (let x = 0; x < width; x += 4) {
          if (input + 3 > packed.length)
            rejectExr("Truncated OpenEXR B44 tile.");
          block[0] = (packed[input] << 8) | packed[input + 1];
          const shift = packed[input + 2] >>> 2;
          if (shift >= 13 && flatBlocks) {
            block.fill(block[0]);
            input += 3;
          } else {
            if (shift >= 13 || input + 14 > packed.length)
              rejectExr("Invalid OpenEXR B44 tile.");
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
                planeRow(plane, y + dy) + 2 * (x + dx),
                half,
                true,
              );
            }
          }
        }
      }
    }
  }
  if (input !== packed.length)
    rejectExr("Trailing bytes in OpenEXR B44 block.");
  return result;
}

/** Reads the full-resolution image of one scanline or tiled part as bottom-row-first linear RGBA. */
export function createExrLoader(
  options: ExrLoaderOptions = {},
): AssetLoader<ExrImage> {
  const max = limit(options.maximumBytes),
    working = limit(options.maximumDecodedBytes),
    layer = options.layer ?? "",
    part = options.part ?? 0;
  if (!Number.isSafeInteger(part) || part < 0)
    throw new RangeError("Invalid OpenEXR part index.");
  return {
    name: "exr",
    async load(response) {
      const bytes = new Uint8Array(
        await readBoundedBytes(response, max, () =>
          rejectExr("OpenEXR storage exceeds its byte limit."),
        ),
      );
      const {
        channels,
        dataWindow,
        displayWindow,
        compression,
        table,
        deep,
        multipart,
        totalChunks,
        partEnds,
        partChunks,
        view,
        tiles,
        chroma,
      } = parseHeader(bytes, layer, working, part);
      const [x0, y0, x1, y1] = dataWindow,
        width = x1 - x0 + 1,
        height = y1 - y0 + 1;
      const lines =
        tiles?.height ??
        (compression === 9
          ? 256
          : compression === 4 || compression >= 6
            ? 32
            : compression === 3 || compression === 5
              ? 16
              : 1);
      const blockWidth = tiles?.width ?? width;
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
      if ((multipart || deep) && count !== partChunks)
        rejectExr("OpenEXR part chunk count does not match its geometry.");
      const tableCount = multipart ? totalChunks : count;
      const prefix = multipart ? 4 : 0;
      const coords = tiles ? 16 : 4;
      const headerSize = coords + (deep ? 24 : 4);
      const rawMax = channels.reduce(
          (n, c) =>
            n +
            c.size *
              (Math.min(width, blockWidth) / c.xSampling) *
              Math.ceil(Math.min(height, lines) / c.ySampling),
          0,
        ),
        payload = table + 8 * tableCount;
      if (payload > bytes.length) rejectExr("Truncated OpenEXR offset table.");
      bounded(
        width * height * 16 +
          tableCount * 8 +
          count +
          (channels.some((c) => c.ySampling > 1)
            ? channels.length * Math.min(height, lines) * 4
            : 0) +
          (compression && !deep ? rawMax * 4 : 0) +
          (compression === 4 ? 1024 * 1024 : 0),
        working,
      );
      const offsets = new Float64Array(tableCount),
        seen = new Uint8Array(count);
      let owner = 0;
      for (let i = 0; i < tableCount; i++) {
        if (i === partEnds[owner]) owner++;
        const offset = Number(view.getBigUint64(table + 8 * i, true));
        if (
          !Number.isSafeInteger(offset) ||
          offset < payload ||
          offset > bytes.length - (multipart ? 4 : headerSize)
        )
          rejectExr("Invalid OpenEXR chunk offset.");
        if (multipart && view.getInt32(offset, true) !== owner)
          rejectExr("OpenEXR chunk belongs to the wrong part.");
        offsets[i] = offset;
      }
      offsets.sort();
      const data = new Float32Array(width * height * 4);
      if (!deep) for (let i = 3; i < data.length; i += 4) data[i] = 1;
      for (let i = 0; i < tableCount; i++) {
        const chunk = offsets[i],
          next = offsets[i + 1] ?? bytes.length;
        if (chunk + prefix > next)
          rejectExr("Overlapping OpenEXR part chunks.");
        if (multipart && view.getInt32(chunk, true) !== part) continue;
        const offset = chunk + prefix;
        if (offset + headerSize > next)
          rejectExr("Truncated OpenEXR chunk header.");
        const levelIndex = tiles ? view.getInt32(offset + 8, true) : 0;
        const level = levels[levelIndex];
        if (
          !level ||
          (tiles && levelIndex !== view.getInt32(offset + 12, true))
        )
          rejectExr("Invalid OpenEXR tile level.");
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
          rejectExr("Duplicate or misaligned OpenEXR block.");
        seen[index] = 1;
        const columns = Math.min(blockWidth, level.width - x0Block),
          rows = Math.min(lines, level.height - y);
        if (deep) {
          await readDeepChunk(
            bytes,
            offset + coords,
            next,
            columns,
            rows,
            tiles ? blockWidth * lines : 0,
            channels,
            compression,
            chroma,
            levelIndex === 0 ? data : undefined,
            ((height - 1 - y) * width + x0Block) * 4,
            width * 4,
            working - data.byteLength - offsets.byteLength - seen.byteLength,
          );
          continue;
        }
        const planes = exrPlanes(columns, rows, y, channels),
          rawSize = planes.reduce(
            (sum, p) => sum + p.size * p.width * p.rows,
            0,
          ),
          size = view.getUint32(offset + headerSize - 4, true),
          start = offset + headerSize;
        if (
          start + size > next ||
          (!size && rawSize !== 0) ||
          size > rawSize ||
          (!compression && size !== rawSize)
        )
          rejectExr("Invalid or overlapping OpenEXR block payload.");
        if (levelIndex !== 0) continue;
        const packed = bytes.subarray(start, start + size);
        let raw: Uint8Array = packed;
        if (size !== rawSize) {
          switch (compression) {
            case 1:
              raw = unfilter(decodeRle(packed, rawSize));
              break;
            case 4:
              raw = decodeExrPiz(packed, planes, rawSize);
              break;
            case 5:
              raw = await decodePxr24(
                packed,
                planes,
                rows,
                y,
                channels,
                rawSize,
              );
              break;
            case 8:
            case 9:
              raw = await decodeExrDwa(
                packed,
                planes,
                channels,
                rawSize,
                working -
                  data.byteLength -
                  count * 9 -
                  channels.length * rows * 4,
              );
              break;
            case 6:
            case 7:
              raw = decodeB44(
                packed,
                planes,
                channels,
                rawSize,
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
            if (c.ySampling > 1 && (y + row) % c.ySampling) continue;
            if (c.component < 0) {
              at += (columns / c.xSampling) * c.size;
              continue;
            }
            for (let x = 0; x < columns; x += c.xSampling) {
              const value =
                c.type === 1
                  ? decodeFloat16(source.getUint16(at, true))
                  : source.getFloat32(at, true);
              at += c.size;
              const dst = base + 4 * x;
              if (c.component === 4) {
                data[dst] = data[dst + 1] = data[dst + 2] = value;
              } else data[dst + c.component] = value;
            }
          }
        }
      }
      // Expand only sampled channels. Ordinary full-resolution RGB images keep
      // their original one-write-per-sample decode path, including tiled images.
      for (const c of channels) {
        if (c.component < 0 || (c.xSampling === 1 && c.ySampling === 1))
          continue;
        const component = c.component === 4 ? 0 : c.component;
        for (let y = 0; y < height; y++) {
          const dstRow = (height - 1 - y) * width;
          const srcRow = dstRow + (y % c.ySampling) * width;
          for (let x = 0; x < width; x++) {
            const dst = 4 * (dstRow + x) + component;
            const value =
              data[4 * (srcRow + x - (x % c.xSampling)) + component];
            data[dst] = value;
            if (c.component === 4) data[dst + 1] = data[dst + 2] = value;
          }
        }
      }
      if (chroma && !deep)
        for (let i = 0; i < data.length; i += 4) {
          const Y = data[i],
            R = Y * (1 + data[i + 1]),
            B = Y * (1 + data[i + 2]);
          data[i] = R;
          data[i + 1] = (Y - chroma[0] * R - chroma[2] * B) / chroma[1];
          data[i + 2] = B;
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
  image: Pick<ExrImage, "width" | "height"> & {
    readonly data: Float32Array | Uint16Array;
  } & Partial<Pick<ExrImage, "dataWindow" | "displayWindow">>,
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
          if (data instanceof Uint16Array && sample === 2) {
            values.setUint16(at, v, true);
          } else if (sample === 2) {
            if (Number.isFinite(v) && Math.abs(v) > 65504)
              throw new RangeError(
                "Finite OpenEXR sample exceeds binary16 range; select float output.",
              );
            values.setUint16(at, encodeFloat16(v), true);
          } else
            values.setFloat32(
              at,
              data instanceof Uint16Array ? decodeFloat16(v) : v,
              true,
            );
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
