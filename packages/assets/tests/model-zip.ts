import { deflateRawSync } from "node:zlib";
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Builds stored or deflated local records, a central directory and optional single-disk ZIP64 forms. */
export function zip(
  entries: [string, string | Buffer][],
  deflate = false,
  zip64 = false,
): Buffer {
  const parts: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const path = Buffer.from(name),
      data = Buffer.from(value),
      bytes = deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46),
      extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(1);
      extra.writeUInt16LE(24, 2);
      [data.length, bytes.length, offset].forEach((n, i) =>
        extra.writeBigUInt64LE(BigInt(n), 4 + 8 * i),
      );
    }
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(zip64 ? 0xffffffff : bytes.length, 20);
    central.writeUInt32LE(zip64 ? 0xffffffff : data.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    parts.push(local, path, bytes);
    directory.push(central, path, extra);
    offset += local.length + path.length + bytes.length;
  }
  const table = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(zip64 ? 65535 : entries.length, 8);
  end.writeUInt16LE(zip64 ? 65535 : entries.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : table.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  if (zip64) {
    const footer = Buffer.alloc(56),
      locator = Buffer.alloc(20);
    footer.writeUInt32LE(0x06064b50);
    footer.writeBigUInt64LE(44n, 4);
    [entries.length, entries.length, table.length, offset].forEach((n, i) =>
      footer.writeBigUInt64LE(BigInt(n), 24 + 8 * i),
    );
    locator.writeUInt32LE(0x07064b50);
    locator.writeBigUInt64LE(BigInt(offset + table.length), 8);
    locator.writeUInt32LE(1, 16);
    return Buffer.concat([...parts, table, footer, locator, end]);
  }
  return Buffer.concat([...parts, table, end]);
}
