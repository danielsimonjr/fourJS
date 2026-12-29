import type { LayoutGlyph } from "./layout.js";

// Unicode 15.1 DerivedJoiningType, Arabic blocks. Join-causing characters
// connect their neighbors without taking a positional form themselves.
const dual =
  /[\u0620\u0626\u0628\u062A-\u062E\u0633-\u063F\u0641-\u0647\u0649-\u064A\u066E-\u066F\u0678-\u0687\u069A-\u06BF\u06C1-\u06C2\u06CC\u06CE\u06D0-\u06D1\u06FA-\u06FC\u06FF\u0750-\u0758\u075C-\u076A\u076D-\u0770\u0772\u0775-\u0777\u077A-\u077F\u0886\u0889-\u088D\u08A0-\u08A9\u08AF-\u08B0\u08B3-\u08B8\u08BA-\u08C8]/u;
const right =
  /[\u0622-\u0625\u0627\u0629\u062F-\u0632\u0648\u0671-\u0673\u0675-\u0677\u0688-\u0699\u06C0\u06C3-\u06CB\u06CD\u06CF\u06D2-\u06D3\u06D5\u06EE-\u06EF\u0759-\u075B\u076B-\u076C\u0771\u0773-\u0774\u0778-\u0779\u0870-\u0882\u088E\u08AA-\u08AC\u08AE\u08B1-\u08B2\u08B9]/u;
const causing = /[\u0640\u0883-\u0885\u200D]/u;
const transparentRe = /[\p{Mn}\p{Me}\p{Cf}]/u;
const formatNonTransparentRe = /[\u0600-\u0605\u06dd\u08e2]/u;

// Joining classes for code points 0..0x08ff:
// 0 = non-joining, 1 = transparent, 2 = right, 3 = dual, 4 = join-causing.
const NON_JOINING = 0;
const TRANSPARENT = 1;
const RIGHT = 2;
const DUAL = 3;
const CAUSING = 4;

let joiningTable: Uint8Array | undefined;

function getJoiningTable(): Uint8Array {
  if (joiningTable) return joiningTable;
  const table = new Uint8Array(0x0900);
  for (let cp = 0; cp < 0x0900; cp += 1) {
    const ch = String.fromCharCode(cp);
    if (causing.test(ch)) {
      table[cp] = CAUSING;
    } else if (transparentRe.test(ch) && !formatNonTransparentRe.test(ch)) {
      table[cp] = TRANSPARENT;
    } else if (dual.test(ch)) {
      table[cp] = DUAL;
    } else if (right.test(ch)) {
      table[cp] = RIGHT;
    }
  }
  joiningTable = table;
  return table;
}

function joiningClass(c: string, table: Uint8Array): number {
  const cp = c.length === 1 ? c.charCodeAt(0) : (c.codePointAt(0) as number);
  if (cp < 0x0900) return table[cp];
  if (cp === 0x200d) return CAUSING;
  if (cp === 0x200c) return NON_JOINING;
  if (transparentRe.test(c)) return TRANSPARENT;
  return NON_JOINING;
}

/** Assign Arabic positional feature masks in logical order before GSUB. */
export function assignForms(
  glyphs: LayoutGlyph[],
  scalars: readonly string[],
): void {
  const table = getJoiningTable();
  let previous: LayoutGlyph | undefined;
  let connects = false;
  for (let index = 0; index < scalars.length; index += 1) {
    const cls = joiningClass(scalars[index], table);
    if (cls === TRANSPARENT) continue;
    const glyph = glyphs[index];
    const joiner = cls === CAUSING;
    const canContinue = cls === DUAL;
    const takesForm = canContinue || cls === RIGHT;
    const joined = connects && (takesForm || joiner);
    if (joined && previous)
      previous.form = previous.form === "fina" ? "medi" : "init";
    if (takesForm) glyph.form = joined ? "fina" : "isol";
    previous = takesForm ? glyph : undefined;
    connects = canContinue || joiner;
  }
}

/** Fast path for BMP single-scalar text where glyphs[i] maps directly to text.charCodeAt(i). */
export function assignFormsBmp(glyphs: LayoutGlyph[], text: string): void {
  const table = getJoiningTable();
  let previous: LayoutGlyph | undefined;
  let connects = false;
  for (let index = 0; index < text.length; index += 1) {
    const cp = text.charCodeAt(index);
    const cls = cp < 0x0900 ? table[cp] : NON_JOINING;
    if (cls === TRANSPARENT) continue;
    const glyph = glyphs[index];
    const joiner = cls === CAUSING;
    const canContinue = cls === DUAL;
    const takesForm = canContinue || cls === RIGHT;
    const joined = connects && (takesForm || joiner);
    if (joined && previous)
      previous.form = previous.form === "fina" ? "medi" : "init";
    if (takesForm) glyph.form = joined ? "fina" : "isol";
    previous = takesForm ? glyph : undefined;
    connects = canContinue || joiner;
  }
}
