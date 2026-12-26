import { coverageIndex } from "./layout-coverage.js";
import { Cursor } from "./cursor.js";

/** Read a GDEF ClassDef. Omitted glyphs belong to class zero. */
function readClasses(
  table: DataView,
  offset: number,
  headerSize: number,
  glyphCount: number,
  maximumClass: number,
): Uint8Array {
  if (offset === 0) return new Uint8Array(0);
  if (offset < headerSize)
    throw new Error("GDEF class definition overlaps its header");
  const cursor = new Cursor(table, offset);
  const classes = new Uint8Array(glyphCount);
  const readClass = () => {
    const value = cursor.u16();
    if (value > maximumClass) throw new Error("Invalid GDEF class value");
    return value;
  };
  const format = cursor.u16();
  if (format === 1) {
    const start = cursor.u16();
    const end = start + cursor.u16();
    if (end > glyphCount)
      throw new Error("GDEF class array exceeds glyph count");
    for (let glyph = start; glyph < end; glyph++) classes[glyph] = readClass();
  } else if (format === 2) {
    const count = cursor.u16();
    let next = 0;
    // Ranges must be sorted and disjoint, so all fills together touch at
    // most glyphCount bytes even for a table full of repeated ranges.
    for (let i = 0; i < count; i++) {
      const start = cursor.u16();
      const end = cursor.u16();
      if (start < next || end < start || end >= glyphCount) {
        throw new Error("Invalid GDEF class range");
      }
      next = end + 1;
      classes.fill(readClass(), start, next);
    }
  } else {
    throw new Error("Unknown GDEF class definition format");
  }
  return classes;
}

/**
 * Read the two GDEF class definitions for shaping. The glyph class is
 * 1 base, 2 ligature, 3 mark or 4 component. The mark attachment class
 * corresponds to the upper byte of an OpenType lookup flag.
 * Mark filtering sets are searched on demand without expanding ranges.
 */
export function readGdefClasses(tables: ReadonlyMap<string, DataView>) {
  const table = tables.get("GDEF");
  if (!table) return undefined;
  const maxp = tables.get("maxp");
  if (!maxp) throw new Error("GDEF requires maxp");
  const glyphCount = maxp.getUint16(4);
  const version = table.getUint32(0);
  const headerSize =
    version === 0x10000
      ? 12
      : version === 0x10002
        ? 14
        : version === 0x10003
          ? 18
          : 0;
  if (!headerSize || table.byteLength < headerSize)
    throw new Error("Invalid GDEF header");
  const glyphs = readClasses(
    table,
    table.getUint16(4),
    headerSize,
    glyphCount,
    4,
  );
  const attachments = readClasses(
    table,
    table.getUint16(10),
    headerSize,
    glyphCount,
    255,
  );
  const sets = headerSize >= 14 ? table.getUint16(12) : 0;
  return {
    inMarkSet: (index: number, glyph: number) => {
      if (
        sets < headerSize ||
        table.getUint16(sets) !== 1 ||
        index >= table.getUint16(sets + 2)
      )
        throw new Error("Invalid GDEF mark set");
      const offset = table.getUint32(sets + 4 + index * 4);
      if (!offset) throw new Error("Missing GDEF mark coverage");
      return coverageIndex(table, sets + offset, glyph) >= 0;
    },
    glyphClass: (glyph: number) => glyphs[glyph] ?? 0,
    markAttachmentClass: (glyph: number) => attachments[glyph] ?? 0,
  };
}
