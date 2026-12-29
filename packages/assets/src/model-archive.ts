import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  ModelBudget,
  modelError,
  modelPartCrc,
  maxPartNameBytes,
  packageReader,
  partPath,
} from "./model-package.js";

/** A canonical package-relative name and its uncompressed contents. */
export interface ModelArchiveEntry {
  /** Unique slash-separated path within the ZIP. */
  readonly name: string;
  /** Bytes to store without compression. */
  readonly data: Uint8Array;
}

/** An indexed ZIP whose requested entries share one cumulative decode budget. */
export interface ModelArchive {
  /** Canonical file paths in directory order. */
  readonly names: readonly string[];
  /** Read a stored or deflated part and check its size and CRC. Each read charges the budget. */
  read(name: string): Promise<Uint8Array<ArrayBuffer>>;
}

/**
 * Read local ZIP parts without filesystem or network access. The input and
 * cumulative decoded limits default to 64 MiB each. The directory accepts at
 * most 4096 entries and up to 4096 bytes per encoded name.
 */
export function readModelArchive(
  bytes: Uint8Array<ArrayBuffer>,
  options: MeshLoaderOptions = {},
): ModelArchive {
  const { decode, maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "ZIP",
  );
  if (!decode || bytes.byteLength > maximumBytes)
    modelError(
      "ZIP",
      "Model ZIP exceeds the input limit or lacks a text decoder.",
    );
  const archive = packageReader(
    new Uint8Array(bytes),
    decode,
    new ModelBudget(maximumDecodedBytes, "ZIP"),
  );
  return {
    names: archive.names,
    /** Stored records are views into the private archive. Return owned bytes for every read. */
    async read(name) {
      const data = await archive.read(name);
      return data.byteLength === data.buffer.byteLength ? data : data.slice();
    },
  };
}

/**
 * Store files in input order in a deterministic ZIP32 archive (up to 65535 entries). Each payload
 * begins on a 64-byte boundary so the same writer can package USDZ layers.
 */
export function writeModelArchive(
  entries: readonly ModelArchiveEntry[],
): Uint8Array<ArrayBuffer> {
  if (entries.length > 65535)
    throw new RangeError("Model ZIP32 exceeds the directory entry limit.");
  const names = new Set<string>();
  const utf8 = new TextEncoder();
  const decoder = new TextDecoder();
  let central = 0,
    directoryBytes = 0;
  const records = entries.map(({ name, data }) => {
    if (
      name.length > maxPartNameBytes ||
      names.has(name) ||
      name !== partPath(name, "", (message) => modelError("ZIP", message))
    )
      throw new RangeError("Expected a unique canonical model ZIP path.");
    const filename = utf8.encode(name);
    if (filename.length > maxPartNameBytes || decoder.decode(filename) !== name)
      throw new RangeError("Invalid or oversized UTF-8 model ZIP path.");
    names.add(name);
    const offset = central;
    const headerEnd = offset + 30 + filename.length;
    let extra = (64 - (headerEnd % 64)) % 64;
    if (extra > 0 && extra < 4) extra += 64;
    const start = headerEnd + extra;
    central = start + data.length;
    directoryBytes += 46 + filename.length;
    return {
      filename,
      offset,
      extra,
      start,
      data,
      crc: modelPartCrc(data),
    };
  });
  const end = central + directoryBytes;
  if (end + 22 > 0xffffffff)
    throw new RangeError("Model package exceeds ZIP32 limits.");
  const bytes = new Uint8Array(end + 22),
    view = new DataView(bytes.buffer);
  const u16 = (offset: number, v: number) => view.setUint16(offset, v, true);
  const u32 = (offset: number, v: number) => view.setUint32(offset, v, true);
  let directory = central;
  for (const { filename, offset, extra, start, data, crc } of records) {
    u32(offset, 0x04034b50);
    const flags = filename.some((byte) => byte >= 128) ? 0x800 : 0;
    u16(offset + 4, 20);
    u16(offset + 6, flags);
    u16(offset + 12, 33);
    u32(offset + 14, crc);
    u32(offset + 18, data.length);
    u32(offset + 22, data.length);
    u16(offset + 26, filename.length);
    u16(offset + 28, extra);
    bytes.set(filename, offset + 30);
    if (extra) {
      u16(start - extra, 0x1986);
      u16(start - extra + 2, extra - 4);
    }
    bytes.set(data, start);
    u32(directory, 0x02014b50);
    u16(directory + 4, 20);
    u16(directory + 6, 20);
    u16(directory + 8, flags);
    u16(directory + 14, 33);
    u32(directory + 16, crc);
    u32(directory + 20, data.length);
    u32(directory + 24, data.length);
    u16(directory + 28, filename.length);
    u32(directory + 42, offset);
    bytes.set(filename, directory + 46);
    directory += 46 + filename.length;
  }
  u32(end, 0x06054b50);
  u16(end + 8, records.length);
  u16(end + 10, records.length);
  u32(end + 12, directoryBytes);
  u32(end + 16, central);
  return bytes;
}
