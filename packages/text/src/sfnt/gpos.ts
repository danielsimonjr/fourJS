import type { readGdefClasses } from "./gdef.js";
import {
  classValue,
  coverageIndex,
  ignoredGlyph,
  type LayoutGlyph,
  type LayoutLookup,
} from "./layout.js";
import type { WorkBudget } from "./work-budget.js";

type Classes = ReturnType<typeof readGdefClasses>;

function requiredOffset(table: DataView, field: number): number {
  const offset = table.getUint16(field);
  if (!offset) throw new Error("Missing GPOS offset");
  return offset;
}

/** Size in bytes of one OpenType ValueRecord, including unused device offsets. */
function valueSize(format: number): number {
  if (format > 0xff) throw new Error("Invalid GPOS value format");
  let size = 0;
  for (let mask = format; mask; mask &= mask - 1) size += 2;
  return size;
}

/** Horizontal, unhinted metrics in design units. Vertical advances and device
 * corrections occupy space in the record but do not affect these metrics. */
function adjust(
  table: DataView,
  at: number,
  format: number,
  glyph: LayoutGlyph,
): void {
  if (format & 1) {
    glyph.x += table.getInt16(at);
    at += 2;
  }
  if (format & 2) {
    glyph.y += table.getInt16(at);
    at += 2;
  }
  if (format & 4) glyph.advance += table.getInt16(at);
}

function requireRecords(table: DataView, start: number, bytes: number): void {
  if (start + bytes > table.byteLength)
    throw new Error("Truncated GPOS records");
}

function single(table: DataView, index: number, glyph: LayoutGlyph): void {
  const format = table.getUint16(0);
  const value = table.getUint16(4);
  const size = valueSize(value);
  if (format === 1) {
    requireRecords(table, 6, size);
    adjust(table, 6, value, glyph);
  } else if (format === 2) {
    const count = table.getUint16(6);
    if (index >= count) throw new Error("Invalid GPOS single coverage index");
    requireRecords(table, 8, count * size);
    adjust(table, 8 + index * size, value, glyph);
  } else throw new Error("Invalid GPOS single format");
}

/** Return the index at which to resume the lookup, or zero for a miss. */
function pair(
  table: DataView,
  index: number,
  glyphs: LayoutGlyph[],
  i: number,
  j: number,
  budget: WorkBudget,
): number {
  const format = table.getUint16(0);
  const a = table.getUint16(4);
  const b = table.getUint16(6);
  const firstSize = valueSize(a);
  const width = firstSize + valueSize(b);
  let at: number;
  if (format === 1) {
    if (index >= table.getUint16(8))
      throw new Error("Invalid GPOS pair coverage index");
    const set = requiredOffset(table, 10 + 2 * index);
    const count = table.getUint16(set);
    const stride = 2 + width;
    requireRecords(table, set + 2, count * stride);
    // PairValueRecords are sorted by second glyph id.
    let lo = 0,
      hi = count;
    while (lo < hi) {
      budget.spend(1);
      const mid = (lo + hi) >>> 1;
      if (table.getUint16(set + 2 + mid * stride) < glyphs[j].id) lo = mid + 1;
      else hi = mid;
    }
    const record = set + 2 + lo * stride;
    if (lo === count || table.getUint16(record) !== glyphs[j].id) return 0;
    at = record + 2;
  } else if (format === 2) {
    const row = classValue(table, requiredOffset(table, 8), glyphs[i].id);
    const col = classValue(table, requiredOffset(table, 10), glyphs[j].id);
    const rows = table.getUint16(12),
      cols = table.getUint16(14);
    if (row >= rows || col >= cols) throw new Error("Invalid GPOS pair class");
    requireRecords(table, 16, rows * cols * width);
    at = 16 + (row * cols + col) * width;
  } else throw new Error("Invalid GPOS pair format");
  adjust(table, at, a, glyphs[i]);
  adjust(table, at + firstSize, b, glyphs[j]);
  // A second value record consumes the second glyph, even if its values are zero.
  return b ? j + 1 : j;
}

/** Anchor formats 2 and 3 supply optional outline and device refinements.
 * Their default design coordinates have the same layout as format 1. */
function anchor(table: DataView, at: number) {
  const format = table.getUint16(at);
  if (format < 1 || format > 3) throw new Error("Invalid GPOS anchor format");
  requireRecords(table, at, 4 + 2 * format);
  return { x: table.getInt16(at + 2), y: table.getInt16(at + 4) };
}

/** Match a MarkArray against a BaseArray, LigatureArray or Mark2Array. */
function attach(
  table: DataView,
  index: number,
  type: number,
  glyphs: LayoutGlyph[],
  i: number,
  gdef: Classes,
  flags: number,
  budget: WorkBudget,
): number {
  if (table.getUint16(0) !== 1) throw new Error("Invalid GPOS mark format");
  let j = i - 1;
  while (j >= 0) {
    budget.spend(1);
    const previous = glyphs[j];
    if (type === 6) {
      if (!ignoredGlyph(previous, flags, gdef)) break;
    } else {
      // Mark-to-base and mark-to-ligature look past intervening marks.
      const isMark = gdef
        ? gdef.glyphClass(previous.id) === 3
        : coverageIndex(table, requiredOffset(table, 2), previous.id) >= 0;
      if (!isMark) break;
    }
    j--;
  }
  if (j < 0) return -1;
  if (type === 6 && glyphs[i].ligatureComponent !== glyphs[j].ligatureComponent)
    return -1;
  const parent = coverageIndex(table, requiredOffset(table, 4), glyphs[j].id);
  if (parent < 0) return -1;
  const classes = table.getUint16(6);
  const marks = requiredOffset(table, 8);
  const bases = requiredOffset(table, 10);
  if (index >= table.getUint16(marks) || parent >= table.getUint16(bases))
    throw new Error("Invalid GPOS mark coverage index");
  const markClass = table.getUint16(marks + 2 + index * 4);
  const offset = table.getUint16(marks + 4 + index * 4);
  if (markClass >= classes || !offset)
    throw new Error("Invalid GPOS mark record");
  let array = bases,
    row = parent;
  if (type === 5) {
    array += requiredOffset(table, bases + 2 + 2 * parent);
    // GSUB remembers which component preceded an intervening mark.
    // A trailing mark defaults to the last component.
    const last = table.getUint16(array) - 1;
    if (last < 0) throw new Error("Empty GPOS ligature attachment");
    row = Math.min(last, glyphs[i].ligatureComponent ?? last);
  }
  const target = table.getUint16(array + 2 + (row * classes + markClass) * 2);
  if (!target) return -1;
  const base = anchor(table, array + target);
  const mark = anchor(table, marks + offset);
  glyphs[i].x = base.x - mark.x;
  glyphs[i].y = base.y - mark.y;
  return j;
}

/**
 * Apply horizontal GPOS SinglePos, PairPos and mark attachments in lookup order.
 * Input glyphs remain in logical order, with design-unit advances already set.
 * Resolve attachment chains after all positioning so later changes to a base's
 * offset and advance propagate to every attached mark, also in RTL runs.
 */
export function applyGpos(
  glyphs: LayoutGlyph[],
  lookups: readonly LayoutLookup[],
  gdef: Classes,
  budget: WorkBudget,
  rtl: boolean,
): void {
  let parents: Int32Array | undefined;
  for (const { type, flags, subtables } of lookups) {
    budget.spend(1);
    if (type !== 1 && type !== 2 && type !== 4 && type !== 5 && type !== 6)
      continue;
    budget.spend(glyphs.length);
    for (let i = 0; i < glyphs.length; i++) {
      const glyph = glyphs[i];
      if (ignoredGlyph(glyph, flags, gdef)) continue;
      for (const table of subtables) {
        budget.spend(1);
        const index = coverageIndex(table, requiredOffset(table, 2), glyph.id);
        if (index < 0) continue;
        if (type === 1) single(table, index, glyph);
        else if (type === 2) {
          let j = i + 1;
          while (j < glyphs.length && ignoredGlyph(glyphs[j], flags, gdef)) {
            budget.spend(1);
            j++;
          }
          if (j === glyphs.length) break;
          const next = pair(table, index, glyphs, i, j, budget);
          if (!next) continue;
          i = next - 1;
        } else {
          const parent = attach(
            table,
            index,
            type,
            glyphs,
            i,
            gdef,
            flags,
            budget,
          );
          if (parent < 0) continue;
          parents ??= new Int32Array(glyphs.length);
          parents[i] = parent + 1;
        }
        break;
      }
    }
  }
  if (!parents) return;
  budget.spend(glyphs.length);
  const origin = new Float64Array(glyphs.length);
  let pen = 0;
  for (let i = 0; i < glyphs.length; i++) {
    const glyph = glyphs[i];
    origin[i] = rtl ? -pen - glyph.advance : pen;
    pen += glyph.advance;
    const parent = parents[i] - 1;
    if (parent < 0) continue;
    glyph.x += glyphs[parent].x + origin[parent] - origin[i];
    glyph.y += glyphs[parent].y;
  }
}
