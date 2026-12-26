/** Work every font may do, however small its file is. */
const BASE_WORK = 1 << 20;

/**
 * Work allowed per byte of font data. Shared subroutines and composite glyphs
 * let one byte draw several points. Large real fonts need less than two.
 */
const WORK_PER_BYTE = 8;

/** The most work any font may do. A full 65535-glyph CJK font needs 19 million. */
const MAXIMUM_WORK = 1 << 25;

/**
 * Limits the points, charstring bytes and dictionary bytes one font may
 * decode. Tables may point many glyphs at the same data, so a small hostile
 * file could otherwise ask for billions of points.
 */
export class WorkBudget {
  #remaining: number;

  constructor(fontBytes: number) {
    this.#remaining = Math.min(
      BASE_WORK + WORK_PER_BYTE * fontBytes,
      MAXIMUM_WORK,
    );
  }

  /** Remaining work before reserving a reusable layout plan. */
  get remaining(): number {
    return this.#remaining;
  }

  spend(amount: number): void {
    this.#remaining -= amount;
    if (this.#remaining < 0) {
      throw new Error("The font needs too much work for its size");
    }
  }
}
