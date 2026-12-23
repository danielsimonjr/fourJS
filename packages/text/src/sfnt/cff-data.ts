import { Cursor, slice } from "./cursor.js";
import type { WorkBudget } from "./work-budget.js";

/** An INDEX: an array of byte strings, located through a table of offsets. */
export class CffIndex {
  readonly count: number;
  /** Position of the first byte after the INDEX. */
  readonly end: number;
  readonly #view: DataView;
  readonly #offsets: number;
  readonly #offsetSize: number;
  /** Offsets count from the byte before the data. */
  readonly #base: number;

  /**
   * Reads the INDEX header at `start`.
   *
   * @param version - The CFF major version. Version 2 has 32-bit counts.
   */
  constructor(view: DataView, start: number, version: number) {
    this.#view = view;
    this.count = version === 1 ? view.getUint16(start) : view.getUint32(start);
    const header = start + (version === 1 ? 2 : 4);
    if (this.count === 0) {
      this.#offsets = this.#offsetSize = this.#base = 0;
      this.end = header;
      return;
    }
    this.#offsetSize = view.getUint8(header);
    if (this.#offsetSize < 1 || this.#offsetSize > 4) {
      throw new Error(`A CFF INDEX has the offset size ${this.#offsetSize}`);
    }
    this.#offsets = header + 1;
    this.#base = header + (this.count + 1) * this.#offsetSize;
    this.end = this.#base + this.#offset(this.count);
    if (this.end > view.byteLength) {
      throw new Error("A CFF INDEX runs past its table");
    }
  }

  item(index: number): DataView {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) {
      throw new Error(
        `A CFF INDEX of ${this.count} items has no item ${index}`,
      );
    }
    return slice(
      this.#view,
      this.#base + this.#offset(index),
      this.#base + this.#offset(index + 1),
    );
  }

  #offset(index: number): number {
    let offset = 0;
    for (let byte = 0; byte < this.#offsetSize; byte += 1) {
      offset =
        offset * 256 +
        this.#view.getUint8(this.#offsets + index * this.#offsetSize + byte);
    }
    return offset;
  }
}

/** DICT operators this reader uses. Two-byte operators are 0x0c00 plus their second byte. */
export const DictOperator = {
  charset: 15,
  charStrings: 17,
  private: 18,
  subroutines: 19,
  variationIndex: 22,
  blend: 23,
  variationStore: 24,
  paintType: 0x0c05,
  charstringType: 0x0c06,
  fontMatrix: 0x0c07,
  registryOrderingSupplement: 0x0c1e,
  fontDicts: 0x0c24,
  fontDictSelect: 0x0c25,
} as const;

/** The operands of each operator in one DICT. */
export type CffDict = ReadonlyMap<number, readonly number[]>;

/** The text of each nibble in a real number. Nibble 13 is reserved. */
const REAL_NIBBLES = "0 1 2 3 4 5 6 7 8 9 . E E- ? -".split(" ");
const REAL_END = 15;

function readReal(cursor: Cursor): number {
  let text = "";
  for (;;) {
    const byte = cursor.u8();
    for (const nibble of [byte >> 4, byte & 15]) {
      if (nibble === REAL_END) {
        const value = Number(text);
        if (text === "" || !Number.isFinite(value)) {
          throw new Error(`A CFF DICT has the invalid number "${text}"`);
        }
        return value;
      }
      text += REAL_NIBBLES[nibble];
    }
  }
}

function readOperand(cursor: Cursor, first: number): number {
  if (first === 28) return cursor.i16();
  if (first === 29) return cursor.i32();
  if (first === 30) return readReal(cursor);
  if (first >= 32 && first <= 246) return first - 139;
  if (first >= 247 && first <= 250) {
    return (first - 247) * 256 + cursor.u8() + 108;
  }
  if (first >= 251 && first <= 254) {
    return -(first - 251) * 256 - cursor.u8() - 108;
  }
  throw new Error(`A CFF DICT uses the reserved byte ${first}`);
}

/** Reads a DICT. Blended values are left out, because no operator here takes them. */
export function readDict(view: DataView, budget: WorkBudget): CffDict {
  budget.spend(view.byteLength);
  const dict = new Map<number, readonly number[]>();
  const cursor = new Cursor(view);
  let operands: number[] = [];
  while (!cursor.atEnd) {
    const first = cursor.u8();
    if (first > DictOperator.variationStore) {
      operands.push(readOperand(cursor, first));
      continue;
    }
    if (first !== DictOperator.blend) {
      dict.set(first === 12 ? 0x0c00 + cursor.u8() : first, operands);
    }
    operands = [];
  }
  return dict;
}

/** One operand that must be a table offset, a size or another small count. */
export function dictInteger(
  dict: CffDict,
  operator: number,
  fallback: number,
  position = 0,
): number {
  const operands = dict.get(operator);
  if (!operands) return fallback;
  const value = operands[position];
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`CFF DICT operator ${operator} has an invalid operand`);
  }
  return value;
}
