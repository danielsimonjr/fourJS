/** FNV-1a 32-bit offset basis and the §33 digest of an empty sequence. */
export const CHECKSUM_SEED = 2166136261;

const FNV_PRIME = 16777619;
const WORD_SIZE = 2 ** 32;

function appendWord(state: number, word: number): number {
  let h = Math.imul(state ^ (word & 0xff), FNV_PRIME);
  h = Math.imul(h ^ ((word >>> 8) & 0xff), FNV_PRIME);
  h = Math.imul(h ^ ((word >>> 16) & 0xff), FNV_PRIME);
  return Math.imul(h ^ (word >>> 24), FNV_PRIME) >>> 0;
}

/**
 * Append a number to a §33 replay checksum without allocating. Callers choose
 * the fields and iteration order. Start with {@link CHECKSUM_SEED} and feed
 * each returned uint32 into the next call.
 *
 * Round to the 1e-6 grid with ties toward positive infinity. Both zeros encode
 * identically. FNV-1a consumes the signed 64-bit two's-complement representation
 * of the grid index as two little-endian words, low word first.
 *
 * @param state Previous uint32 digest.
 * @param value Finite number whose rounded product with 1e6 is a safe integer.
 * @returns The updated uint32 digest.
 * @throws RangeError for a non-finite value or an unsafe grid index.
 */
export function appendChecksumFloat(state: number, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Checksum inputs must be finite numbers, got ${String(value)}.`,
    );
  }
  const q = Math.round(value * 1e6);
  if (!Number.isSafeInteger(q)) {
    throw new RangeError(
      `Checksum input ${String(value)} quantizes outside the 53-bit-safe range.`,
    );
  }
  // Convert to uint32 only after checking the full index. Subtracting its
  // low word leaves an exact multiple of 2^32, including for negative q.
  const low = q >>> 0;
  const high = (q - low) / WORD_SIZE;
  return appendWord(appendWord(state, low), high);
}
