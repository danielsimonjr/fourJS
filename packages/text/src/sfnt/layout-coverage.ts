/** Counted arrays use 16-bit lengths. Check the whole array before searching. */
export function countAt(
  table: DataView,
  offset: number,
  stride: number,
): number {
  const count = table.getUint16(offset);
  if (offset + 2 + count * stride > table.byteLength)
    throw new RangeError("Truncated OpenType layout array");
  return count;
}

/** Format 2 Coverage and ClassDef records have identical sorted intervals. */
function rangeRecord(table: DataView, offset: number, id: number): number {
  let lo = 0,
    hi = countAt(table, offset + 2, 6);
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const at = offset + 4 + 6 * mid;
    const first = table.getUint16(at),
      last = table.getUint16(at + 2);
    if (first > last) throw new Error("Reversed OpenType layout range");
    if (id < first) hi = mid;
    else if (id > last) lo = mid + 1;
    else return at;
  }
  return -1;
}

/** Binary search a Coverage table without expanding ranges. A miss returns -1. */
export function coverageIndex(
  table: DataView,
  offset: number,
  id: number,
): number {
  const format = table.getUint16(offset);
  if (format === 1) {
    let lo = 0,
      hi = countAt(table, offset + 2, 2);
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const glyph = table.getUint16(offset + 4 + 2 * mid);
      if (id < glyph) hi = mid;
      else if (id > glyph) lo = mid + 1;
      else return mid;
    }
    return -1;
  }
  if (format !== 2) throw new Error("Unknown OpenType coverage format");
  const at = rangeRecord(table, offset, id);
  return at < 0 ? -1 : table.getUint16(at + 4) + id - table.getUint16(at);
}

/** Look up an OpenType ClassDef. Unlisted glyphs belong to class zero. */
export function classValue(
  table: DataView,
  offset: number,
  id: number,
): number {
  const format = table.getUint16(offset);
  if (format === 1) {
    const i = id - table.getUint16(offset + 2);
    const count = countAt(table, offset + 4, 2);
    return i < 0 || i >= count ? 0 : table.getUint16(offset + 6 + i * 2);
  }
  if (format !== 2) throw new Error("Unknown OpenType class format");
  const at = rangeRecord(table, offset, id);
  return at < 0 ? 0 : table.getUint16(at + 4);
}

/** 64-slot direct-mapped cache for `coverageIndex` on an immutable subtable. */
export function cachedCoverageIndex(
  table: DataView,
  offset: number,
  id: number,
  cache: Int32Array,
): number {
  const slot = (id & 63) << 1;
  if (cache[slot] === id) return cache[slot + 1];
  const idx = coverageIndex(table, offset, id);
  cache[slot] = id;
  cache[slot + 1] = idx;
  return idx;
}

/** 64-slot direct-mapped cache for `classValue` on an immutable subtable. */
export function cachedClassValue(
  table: DataView,
  offset: number,
  id: number,
  cache: Int32Array,
): number {
  const slot = (id & 63) << 1;
  if (cache[slot] === id) return cache[slot + 1];
  const cls = classValue(table, offset, id);
  cache[slot] = id;
  cache[slot + 1] = cls;
  return cls;
}
