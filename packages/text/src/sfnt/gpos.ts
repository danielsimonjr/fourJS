import { matchContext } from "./contextual.js";
import type { readGdefClasses } from "./gdef.js";
import {
  cachedClassValue,
  cachedCoverageIndex,
  coverageIndex,
  ignoredGlyph,
  type LayoutGlyph,
  type LayoutLookup,
  type SubtableCache,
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
  cache: SubtableCache,
): number {
  const format = cache.format;
  let a: number;
  let b: number;
  let firstSize: number;
  let width: number;
  let at: number;
  if (format === 1) {
    a = table.getUint16(4);
    b = table.getUint16(6);
    firstSize = valueSize(a);
    width = firstSize + valueSize(b);
    if (index >= table.getUint16(8))
      throw new Error("Invalid GPOS pair coverage index");
    const set = requiredOffset(table, 10 + 2 * index);
    const count = table.getUint16(set);
    const stride = 2 + width;
    requireRecords(table, set + 2, count * stride);
    // PairValueRecords are sorted by second glyph id.
    let lo = 0,
      hi = count;
    const secondId = glyphs[j].id;
    while (lo < hi) {
      budget.spend(1);
      const mid = (lo + hi) >>> 1;
      if (table.getUint16(set + 2 + mid * stride) < secondId) lo = mid + 1;
      else hi = mid;
    }
    const record = set + 2 + lo * stride;
    if (lo === count || table.getUint16(record) !== secondId) return 0;
    at = record + 2;
  } else if (format === 2) {
    if (cache.c1Cache === undefined) {
      a = table.getUint16(4);
      b = table.getUint16(6);
      firstSize = valueSize(a);
      width = firstSize + valueSize(b);
      const classDef1 = requiredOffset(table, 8);
      const classDef2 = requiredOffset(table, 10);
      const rows = table.getUint16(12);
      const cols = table.getUint16(14);
      requireRecords(table, 16, rows * cols * width);
      cache.pairA = a;
      cache.pairB = b;
      cache.pairFirstSize = firstSize;
      cache.pairWidth = width;
      cache.pairClassDef1 = classDef1;
      cache.pairClassDef2 = classDef2;
      cache.pairRows = rows;
      cache.pairCols = cols;
      cache.c1Cache = new Int32Array(128).fill(-1);
      cache.c2Cache = new Int32Array(128).fill(-1);
    } else {
      a = cache.pairA!;
      b = cache.pairB!;
      firstSize = cache.pairFirstSize!;
      width = cache.pairWidth!;
    }
    const row = cachedClassValue(
      table,
      cache.pairClassDef1!,
      glyphs[i].id,
      cache.c1Cache,
    );
    const col = cachedClassValue(
      table,
      cache.pairClassDef2!,
      glyphs[j].id,
      cache.c2Cache!,
    );
    if (row >= cache.pairRows! || col >= cache.pairCols!)
      throw new Error("Invalid GPOS pair class");
    at = 16 + (row * cache.pairCols! + col) * width;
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

interface Pass {
  glyphs: LayoutGlyph[];
  gdef: Classes;
  budget: WorkBudget;
  rtl: boolean;
  /** One-based parent index. Positive links are marks, negative links are cursive. */
  parents?: Int32Array;
}

/** Join the previous exit to the current entry. Run direction determines
 * horizontal metrics. The independent RightToLeft flag selects the glyph
 * which stays on the baseline, even for a chain spanning multiple letters. */
function cursive(
  pass: Pass,
  table: DataView,
  index: number,
  i: number,
  flags: number,
): boolean {
  if (table.getUint16(0) !== 1) throw new Error("Invalid GPOS cursive format");
  const count = table.getUint16(4);
  requireRecords(table, 6, count * 4);
  if (index >= count) throw new Error("Invalid GPOS cursive coverage index");
  const entryOffset = table.getUint16(6 + 4 * index);
  if (!entryOffset) return false;
  const { glyphs, budget, gdef, rtl } = pass;
  let j = i - 1;
  while (j >= 0 && ignoredGlyph(glyphs[j], flags, gdef)) {
    budget.spend(1);
    j--;
  }
  if (j < 0) return false;
  const prev = glyphs[j],
    current = glyphs[i];
  const previousIndex = coverageIndex(table, requiredOffset(table, 2), prev.id);
  if (previousIndex < 0) return false;
  if (previousIndex >= count)
    throw new Error("Invalid GPOS cursive coverage index");
  const exitOffset = table.getUint16(8 + 4 * previousIndex);
  if (!exitOffset) return false;
  const entry = anchor(table, entryOffset),
    exit = anchor(table, exitOffset);
  if (rtl) {
    const delta = exit.x + prev.x;
    prev.advance -= delta;
    prev.x -= delta;
    current.advance = entry.x + current.x;
  } else {
    prev.advance = exit.x + prev.x;
    const delta = entry.x + current.x;
    current.advance -= delta;
    current.x -= delta;
  }
  const child = flags & 1 ? j : i,
    parent = flags & 1 ? i : j;
  const links = (pass.parents ??= new Int32Array(glyphs.length));
  // A later lookup can reverse the link between the same two glyphs.
  if (links[parent] === -child - 1) {
    links[parent] = 0;
    glyphs[parent].y = 0;
  }
  links[child] = -parent - 1;
  glyphs[child].y = flags & 1 ? entry.y - exit.y : exit.y - entry.y;
  return true;
}

/** Apply only at the selected glyph. A contextual action has its own flags
 * and never scans forward to find a more convenient target. */
const EMPTY_CACHE = new Int32Array(0);

function applyAt(
  pass: Pass,
  lookup: LayoutLookup,
  i: number,
  depth: number,
): number {
  if (depth > 8) throw new Error("GPOS lookup recursion limit exceeded");
  const { glyphs, gdef, budget } = pass;
  const { type, flags, subtables } = lookup;
  const glyph = glyphs[i];
  if (ignoredGlyph(glyph, flags, gdef)) return i + 1;
  let caches = lookup._caches;
  for (let s = 0; s < subtables.length; s += 1) {
    const table = subtables[s];
    budget.spend(1);
    let cache: SubtableCache | undefined = caches?.[s];
    if (type === 7 || type === 8) {
      if (!cache) {
        const format = table.getUint16(0);
        if (format === 1 || format === 2) {
          const covOff = table.getUint16(2);
          if (!covOff) throw new Error("Missing OpenType sequence offset");
          cache = {
            format,
            coverage: covOff,
            covCache: new Int32Array(128).fill(-1),
          };
          if (!caches) {
            caches = new Array(subtables.length);
            lookup._caches = caches;
          }
          caches[s] = cache;
        } else if (format === 3) {
          cache = {
            format,
            coverage: 0,
            covCache: EMPTY_CACHE,
            fmt3CovCaches: new Map(),
          };
          if (!caches) {
            caches = new Array(subtables.length);
            lookup._caches = caches;
          }
          caches[s] = cache;
        }
      }
      const match = matchContext(
        { glyphs, gdef, budget, flags },
        table,
        i,
        type === 8,
        cache,
      );
      if (!match) continue;
      const { count, records, positions } = match;
      budget.spend(count);
      for (let k = 0; k < count; k++) {
        const at = records + 4 * k;
        const target = table.getUint16(at);
        if (target >= positions.length)
          throw new Error("Invalid GPOS sequence index");
        if (!lookup.resolve) throw new Error("Missing GPOS lookup resolver");
        const child = lookup.resolve(table.getUint16(at + 2), budget);
        if (child.type < 1 || child.type > 8)
          throw new Error("Invalid nested GPOS type");
        applyAt(pass, child, positions[target], depth + 1);
      }
      // Even a blocking rule with no actions consumes its matched input.
      return positions[positions.length - 1] + 1;
    }
    if (!cache) {
      const format = table.getUint16(0);
      const coverage = requiredOffset(table, 2);
      cache = {
        format,
        coverage,
        covCache: new Int32Array(128).fill(-1),
      };
      if (!caches) {
        caches = new Array(subtables.length);
        lookup._caches = caches;
      }
      caches[s] = cache;
    }
    const index = cachedCoverageIndex(
      table,
      cache.coverage,
      glyph.id,
      cache.covCache,
    );
    if (index < 0) continue;
    if (type === 1) single(table, index, glyph);
    else if (type === 2) {
      let j = i + 1;
      while (j < glyphs.length && ignoredGlyph(glyphs[j], flags, gdef)) {
        budget.spend(1);
        j++;
      }
      if (j === glyphs.length) break;
      const next = pair(table, index, glyphs, i, j, budget, cache);
      if (!next) continue;
      return next;
    } else if (type === 3) {
      if (!cursive(pass, table, index, i, flags)) continue;
    } else {
      const parent = attach(table, index, type, glyphs, i, gdef, flags, budget);
      if (parent < 0) continue;
      pass.parents ??= new Int32Array(glyphs.length);
      pass.parents[i] = parent + 1;
    }
    break;
  }
  return i + 1;
}

/** Resolve mark and cursive chains in parent-first order without recursive
 * calls. Each link is followed at most once, including forward RTL links. */
function resolveAttachments(pass: Pass): void {
  const { parents, glyphs, budget, rtl } = pass;
  if (!parents) return;
  budget.spend(glyphs.length);
  const origin = new Float64Array(glyphs.length);
  let pen = 0;
  for (let i = 0; i < glyphs.length; i++) {
    const glyph = glyphs[i];
    origin[i] = rtl ? -pen - glyph.advance : pen;
    pen += glyph.advance;
  }
  const path: number[] = [];
  const visiting = new Uint8Array(glyphs.length);
  for (let i = 0; i < glyphs.length; i++) {
    let p = i;
    while (parents[p]) {
      budget.spend(1);
      if (visiting[p]) throw new Error("Cyclic GPOS attachments");
      visiting[p] = 1;
      path.push(p);
      p = Math.abs(parents[p]) - 1;
    }
    while (path.length) {
      const child = path.pop()!;
      if (parents[child] > 0)
        glyphs[child].x += glyphs[p].x + origin[p] - origin[child];
      glyphs[child].y += glyphs[p].y;
      parents[child] = 0;
      p = child;
    }
  }
}

/** Apply horizontal GPOS lookups in font order to logical-order glyphs
 * with design-unit advances. Nested positioning shares the run's budget
 * and attachment state. Resolve anchors after all metric changes. */
export function applyGpos(
  glyphs: LayoutGlyph[],
  lookups: readonly LayoutLookup[],
  gdef: Classes,
  budget: WorkBudget,
  rtl: boolean,
): void {
  const pass: Pass = { glyphs, gdef, budget, rtl };
  const len = glyphs.length;
  for (let l = 0; l < lookups.length; l += 1) {
    const lookup = lookups[l];
    budget.spend(1);
    const type = lookup.type;
    if (type < 1 || type > 8) continue;
    budget.spend(len);
    const fastCache =
      type <= 6 && lookup.subtables.length === 1
        ? lookup._caches?.[0]
        : undefined;
    if (fastCache !== undefined) {
      const table = lookup.subtables[0];
      const covOff = fastCache.coverage;
      const covCache = fastCache.covCache;
      const flags = lookup.flags;
      const hasSkipFlags = (flags & 0xff1e) !== 0 && gdef !== undefined;
      for (let i = 0; i < len; ) {
        const glyph = glyphs[i];
        if (hasSkipFlags && ignoredGlyph(glyph, flags, gdef)) {
          i += 1;
          continue;
        }
        const id = glyph.id;
        const slot = (id & 63) << 1;
        let index: number;
        if (covCache[slot] === id) {
          index = covCache[slot + 1];
        } else {
          index = coverageIndex(table, covOff, id);
          covCache[slot] = id;
          covCache[slot + 1] = index;
        }
        if (index < 0) {
          budget.spend(1);
          i += 1;
          continue;
        }
        i = applyAt(pass, lookup, i, 0);
      }
      continue;
    }
    for (let i = 0; i < len; ) i = applyAt(pass, lookup, i, 0);
  }
  resolveAttachments(pass);
}
