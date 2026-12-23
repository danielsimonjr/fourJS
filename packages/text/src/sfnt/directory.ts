import { FourError } from "@fourjs/core";

/** SFNT version tags this decoder accepts: 1.0 TrueType, `OTTO` and `true`. */
const SFNT_VERSIONS = [0x00010000, 0x4f54544f, 0x74727565];

/** The most table-directory entries one font may declare. */
const MAXIMUM_SFNT_TABLES = 4096;

/** Tables that every accepted font needs, whichever outlines it has. */
const REQUIRED_TABLES = ["head", "hhea", "maxp", "cmap", "hmtx"];

/**
 * Reads the SFNT table directory (§96). Each returned view covers one table,
 * so reading through it cannot leave that table.
 *
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for a truncated header, an
 * unknown version tag, a directory or table outside the file, and a missing
 * required table.
 */
export function readTableDirectory(
  font: Uint8Array,
): ReadonlyMap<string, DataView> {
  if (font.byteLength < 12) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font is shorter than an SFNT header",
      { context: { byteLength: font.byteLength } },
    );
  }
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tag = view.getUint32(0);
  if (!SFNT_VERSIONS.includes(tag)) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font is not a TrueType or OpenType/CFF SFNT",
      { context: { tag } },
    );
  }
  const count = view.getUint16(4);
  if (count > MAXIMUM_SFNT_TABLES || 12 + count * 16 > view.byteLength) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Font table directory is truncated or oversized",
      {
        context: {
          tables: count,
          byteLength: view.byteLength,
          maximumTables: MAXIMUM_SFNT_TABLES,
        },
      },
    );
  }
  const tables = new Map<string, DataView>();
  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16;
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset > view.byteLength || length > view.byteLength - offset) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Font table lies outside the file",
        {
          context: {
            table: index,
            offset,
            length,
            byteLength: view.byteLength,
          },
        },
      );
    }
    tables.set(
      String.fromCharCode(...font.subarray(record, record + 4)),
      new DataView(font.buffer, font.byteOffset + offset, length),
    );
  }
  for (const table of REQUIRED_TABLES) {
    if (!tables.has(table)) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Font is missing a required table",
        { context: { table } },
      );
    }
  }
  return tables;
}
