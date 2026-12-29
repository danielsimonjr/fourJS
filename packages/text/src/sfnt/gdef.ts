import { coverageIndex } from "./layout-coverage.js";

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
  const format = table.getUint16(offset);
  const classes = new Uint8Array(glyphCount);
  if (format === 1) {
    const start = table.getUint16(offset + 2);
    const count = table.getUint16(offset + 4);
    const end = start + count;
    if (end > glyphCount)
      throw new Error("GDEF class array exceeds glyph count");
    if (offset + 6 + count * 2 > table.byteLength)
      throw new RangeError("Truncated GDEF class array");
    for (let i = 0; i < count; i += 1) {
      const value = table.getUint16(offset + 6 + i * 2);
      if (value > maximumClass) throw new Error("Invalid GDEF class value");
      classes[start + i] = value;
    }
  } else if (format === 2) {
    const count = table.getUint16(offset + 2);
    if (offset + 4 + count * 6 > table.byteLength)
      throw new RangeError("Truncated GDEF class ranges");
    let next = 0;
    // Ranges must be sorted and disjoint, so all fills together touch at
    // most glyphCount bytes even for a table full of repeated ranges.
    for (let i = 0; i < count; i += 1) {
      const at = offset + 4 + i * 6;
      const start = table.getUint16(at);
      const end = table.getUint16(at + 2);
      if (start < next || end < start || end >= glyphCount) {
        throw new Error("Invalid GDEF class range");
      }
      const value = table.getUint16(at + 4);
      if (value > maximumClass) throw new Error("Invalid GDEF class value");
      next = end + 1;
      if (start === end) classes[start] = value;
      else classes.fill(value, start, next);
    }
  } else {
    throw new Error("Unknown GDEF class definition format");
  }
  return classes;
}

/** The raw class arrays are optional for callback-based lookup providers. */
interface GdefClasses {
  readonly glyphs?: Uint8Array;
  readonly attachments?: Uint8Array;
  glyphClass(glyph: number): number;
  markAttachmentClass(glyph: number): number;
  inMarkSet(index: number, glyph: number): boolean;
}

/**
 * Read the two GDEF class definitions for shaping. The glyph class is
 * 1 base, 2 ligature, 3 mark or 4 component. The mark attachment class
 * corresponds to the upper byte of an OpenType lookup flag.
 * Mark filtering sets are searched on demand without expanding ranges.
 */
export function readGdefClasses(
  tables: ReadonlyMap<string, DataView>,
): GdefClasses | undefined {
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
    glyphs,
    attachments,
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
