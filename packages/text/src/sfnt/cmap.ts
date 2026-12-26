/*
 * Reads the character map in the `cmap` table.
 *
 * Portions are from opentype.js, Copyright (c) 2020 Frederik De Bleser. See
 * ../../OPENTYPE-LICENSE.
 */
import { Cursor } from "./cursor.js";
import { macRomanToUnicode } from "./mac-roman.js";

/** The number of Unicode code points. */
const CODE_POINTS = 0x110000;

type AddMapping = (code: number, glyph: number) => void;

function readFormat0(cmap: DataView, start: number, add: AddMapping): void {
  for (let code = 0; code < 256; code += 1) {
    add(code, cmap.getUint8(start + 6 + code));
  }
}

function readFormat4(cmap: DataView, start: number, add: AddMapping): void {
  const segmentCount = cmap.getUint16(start + 6) >> 1;
  const ends = start + 14;
  const starts = ends + segmentCount * 2 + 2;
  const deltas = starts + segmentCount * 2;
  const rangeOffsets = deltas + segmentCount * 2;
  let next = 0;
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const first = cmap.getUint16(starts + segment * 2);
    // 0xFFFF only marks the end of the table. Its range offset may be invalid.
    const last = Math.min(cmap.getUint16(ends + segment * 2), 0xfffe);
    const delta = cmap.getUint16(deltas + segment * 2);
    const rangeOffsetAt = rangeOffsets + segment * 2;
    const rangeOffset = cmap.getUint16(rangeOffsetAt);
    for (let code = Math.max(first, next); code <= last; code += 1) {
      if (rangeOffset === 0) {
        add(code, (code + delta) & 0xffff);
        continue;
      }
      // The range offset counts from its own position in the table.
      const glyph = cmap.getUint16(
        rangeOffsetAt + rangeOffset + (code - first) * 2,
      );
      add(code, glyph === 0 ? 0 : (glyph + delta) & 0xffff);
    }
    next = Math.max(next, last + 1);
  }
}

/** Format 13 assigns one glyph to a whole range. Keep the triples, including
 * their order, without allocating a Map entry per code point. */
export class GlyphRanges implements ReadonlyMap<number, number> {
  readonly #groups: Uint32Array;
  #used = 0;
  #size = 0;
  #dense?: Uint16Array;

  constructor(groupCount: number) {
    this.#groups = new Uint32Array(3 * Math.min(groupCount, CODE_POINTS));
  }

  add(first: number, last: number, glyph: number): void {
    const groups = this.#groups;
    if (!this.#dense && this.#used && first <= groups[this.#used - 2]) {
      // Preserve the old last-valid-mapping rule for out-of-order or
      // overlapping groups. This exceptional path costs at most 2.125 MiB.
      this.#dense = new Uint16Array(CODE_POINTS);
      for (let i = 0; i < this.#used; i += 3)
        this.#dense.fill(groups[i + 2], groups[i], groups[i + 1] + 1);
    }
    if (this.#dense) {
      for (let code = first; code <= last; code++) {
        if (!this.#dense[code]) this.#size++;
        this.#dense[code] = glyph;
      }
      return;
    }
    groups[this.#used++] = first;
    groups[this.#used++] = last;
    groups[this.#used++] = glyph;
    this.#size += last - first + 1;
  }

  get size() {
    return this.#size;
  }

  get(code: number): number | undefined {
    if (!Number.isInteger(code)) return undefined;
    if (this.#dense) return this.#dense[code] || undefined;
    let lo = 0,
      hi = this.#used / 3;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (code < this.#groups[mid * 3]) hi = mid;
      else if (code > this.#groups[mid * 3 + 1]) lo = mid + 1;
      else return this.#groups[mid * 3 + 2];
    }
    return undefined;
  }

  has(code: number) {
    return this.get(code) !== undefined;
  }

  /** Iterate one representative per range when constructing a typeface. */
  *ranges(): Generator<[number, number, number]> {
    if (this.#dense) {
      for (let i = 0; i < CODE_POINTS;) {
        const first = i,
          glyph = this.#dense[i++];
        while (this.#dense[i] === glyph) i++;
        if (glyph) yield [first, i - 1, glyph];
      }
      return;
    }
    for (let i = 0; i < this.#used; i += 3)
      yield [this.#groups[i], this.#groups[i + 1], this.#groups[i + 2]];
  }

  *entries(): Generator<[number, number], undefined> {
    for (const [first, last, glyph] of this.ranges())
      for (let code = first; code <= last; code++) yield [code, glyph];
  }

  [Symbol.iterator]() {
    return this.entries();
  }
  *keys(): Generator<number, undefined> {
    for (const [code] of this) yield code;
  }
  *values(): Generator<number, undefined> {
    for (const [, glyph] of this) yield glyph;
  }
  forEach(
    callback: (
      value: number,
      key: number,
      map: ReadonlyMap<number, number>,
    ) => void,
    thisArg?: unknown,
  ) {
    for (const [code, glyph] of this) callback.call(thisArg, glyph, code, this);
  }
}

/** Format 12 numbers the glyphs of a group in sequence. In format 13 they share one. */
function readFormat12Or13(
  cmap: DataView,
  start: number,
  format: number,
  add: AddMapping,
  glyphCount: number,
  platform: number,
): GlyphRanges | undefined {
  const cursor = new Cursor(cmap, start + 12);
  const groupCount = cursor.u32();
  if (groupCount > Math.floor((cmap.byteLength - cursor.position) / 12))
    throw new RangeError("Truncated cmap group array");
  // Macintosh Roman remaps at most 256 keys, independently of group width.
  const ranges =
    format === 13 && platform !== 1 ? new GlyphRanges(groupCount) : undefined;
  let mapped = 0;
  for (let group = 0; group < groupCount; group += 1) {
    const first = cursor.u32();
    const last = cursor.u32();
    const glyph = cursor.u32();
    if (last >= CODE_POINTS) {
      throw new Error("The cmap table maps codes beyond Unicode");
    }
    mapped += Math.max(0, last - first + 1);
    if (mapped > CODE_POINTS) {
      throw new Error("The cmap table maps too many codes");
    }
    if (ranges) {
      if (first <= last && glyph > 0 && glyph < glyphCount)
        ranges.add(first, last, glyph);
      continue;
    }
    for (let code = first; code <= last; code += 1) {
      add(code, format === 12 ? glyph + code - first : glyph);
    }
  }
  return ranges;
}

/**
 * Finds the subtable to read: the last Unicode or symbol one, which has the
 * widest repertoire in the order that the table must follow. Macintosh Roman
 * is used only when there is no other.
 */
function findSubtable(cmap: DataView): { start: number; platform: number } {
  let macintosh: number | undefined;
  for (let index = cmap.getUint16(2) - 1; index >= 0; index -= 1) {
    const record = 4 + index * 8;
    const platform = cmap.getUint16(record);
    const encoding = cmap.getUint16(record + 2);
    const start = cmap.getUint32(record + 4);
    if (
      (platform === 3 && [0, 1, 10].includes(encoding)) ||
      // Encoding 5 holds variation sequences, not characters.
      (platform === 0 && encoding <= 6 && encoding !== 5)
    ) {
      return { start, platform };
    }
    if (platform === 1 && encoding === 0) macintosh ??= start;
  }
  if (macintosh === undefined) {
    throw new Error("The font has no Unicode, symbol or Macintosh Roman cmap");
  }
  return { start: macintosh, platform: 1 };
}

/**
 * Reads the character map: the glyph of each code point that has one, in
 * ascending order. Codes mapped to glyph 0 or to a glyph the font lacks are
 * missing characters, so they are left out. A symbol font keeps its private
 * codes from U+F000.
 *
 * Reads formats 0, 4, 12 and 13.
 */
export function readCharacterMap(
  cmap: DataView,
  glyphCount: number,
): ReadonlyMap<number, number> {
  if (cmap.getUint16(0) !== 0) {
    throw new Error("The cmap table has an unknown version");
  }
  const { start, platform } = findSubtable(cmap);
  const format = cmap.getUint16(start);
  // Every 16-bit format has its language here, as a Macintosh code plus one.
  const language = cmap.getUint16(start + 4) - 1;
  const glyphs = new Map<number, number>();
  let ascending = true;
  let highest = -1;
  const add: AddMapping = (code, glyph) => {
    if (glyph === 0 || glyph >= glyphCount) return;
    const character = platform === 1 ? macRomanToUnicode(code, language) : code;
    if (character === undefined) return;
    ascending &&= character > highest;
    highest = character;
    glyphs.set(character, glyph);
  };
  if (format === 0) readFormat0(cmap, start, add);
  else if (format === 4) readFormat4(cmap, start, add);
  else if (format === 12 || format === 13) {
    const ranges = readFormat12Or13(
      cmap,
      start,
      format,
      add,
      glyphCount,
      platform,
    );
    if (ranges) return ranges;
  } else throw new Error(`The cmap subtable format ${format} is not supported`);
  return ascending
    ? glyphs
    : new Map([...glyphs].sort(([left], [right]) => left - right));
}
