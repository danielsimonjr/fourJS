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

/** Format 12 numbers the glyphs of a group in sequence. In format 13 they share one. */
function readFormat12Or13(
  cmap: DataView,
  start: number,
  format: number,
  add: AddMapping,
): void {
  const cursor = new Cursor(cmap, start + 12);
  const groupCount = cursor.u32();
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
    for (let code = first; code <= last; code += 1) {
      add(code, format === 12 ? glyph + code - first : glyph);
    }
  }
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
    readFormat12Or13(cmap, start, format, add);
  } else throw new Error(`The cmap subtable format ${format} is not supported`);
  return ascending
    ? glyphs
    : new Map([...glyphs].sort(([left], [right]) => left - right));
}
