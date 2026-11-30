/** A file stored without compression in a USDZ package. */
export interface UsdzEntry {
  name: string;
  data: Uint8Array;
}

let crcTable: Uint32Array | undefined;

/** Packs the root layer first and aligns the contents of every ZIP32 entry to 64 bytes. */
export function packageUsdz(
  entries: readonly UsdzEntry[],
): Uint8Array<ArrayBuffer> {
  if (entries.length > 65535)
    throw new RangeError("USDZ exceeds ZIP32 entry limits.");
  const table = (crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  }));
  const utf8 = new TextEncoder();
  let central = 0,
    directoryBytes = 0;
  const records = entries.map(({ name, data }) => {
    const filename = utf8.encode(name);
    const offset = central;
    const headerEnd = offset + 30 + filename.length;
    let extra = (64 - (headerEnd % 64)) % 64;
    if (extra > 0 && extra < 4) extra += 64;
    const start = headerEnd + extra;
    central = start + data.length;
    directoryBytes += 46 + filename.length;
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    return {
      filename,
      offset,
      extra,
      start,
      data,
      crc: (crc ^ 0xffffffff) >>> 0,
    };
  });
  const end = central + directoryBytes;
  if (end + 22 > 0xffffffff)
    throw new RangeError("USDZ package exceeds ZIP32 limits.");
  const bytes = new Uint8Array(end + 22),
    view = new DataView(bytes.buffer);
  const u16 = (offset: number, v: number) => view.setUint16(offset, v, true);
  const u32 = (offset: number, v: number) => view.setUint32(offset, v, true);
  let directory = central;
  for (const { filename, offset, extra, start, data, crc } of records) {
    u32(offset, 0x04034b50);
    u16(offset + 4, 20);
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
