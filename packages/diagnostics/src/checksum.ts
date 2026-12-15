/**
 * Incremental and one-shot checksums for diagnostics and replay (§33).
 * The numeric encoding lives in @fourjs/core so simulations can use it
 * directly without depending on diagnostics.
 */
import { CHECKSUM_SEED, appendChecksumFloat } from "@fourjs/core";

/**
 * An incremental FNV-1a hasher over quantized floats.
 *
 * The digest depends on the values *and their insertion order*; feeding the
 * same sequence to two hashers always yields the same digest.
 */
export interface Checksum {
  /**
   * Absorbs one value.
   *
   * @throws RangeError if `x` is `NaN`, infinite, or quantizes outside the
   * 53-bit-safe integer range.
   */
  addFloat(x: number): void;

  /** Absorb UTF-16 code units in order, using the same numeric encoding as addFloats. */
  addText(text: string): void;

  /**
   * Absorbs every value of `xs` in iteration order.
   *
   * @throws RangeError on the first unusable value; values already absorbed
   * stay absorbed, so a hasher that threw should be discarded.
   */
  addFloats(xs: Iterable<number>): void;

  /**
   * The current digest as a uint32.
   *
   * Non-destructive: FNV-1a has no finalization step, so the hasher may keep
   * absorbing values afterwards and `digest()` may be called repeatedly.
   */
  digest(): number;
}

/**
 * Creates an incremental checksum hasher (§33, D6).
 *
 * @returns a fresh {@link Checksum} seeded with the FNV-1a offset basis
 *
 * @example
 * ```ts
 * const checksum = createChecksum();
 * checksum.addFloats(node.transform.worldMatrix.elements);
 * const digest = checksum.digest();
 * ```
 */
export function createChecksum(): Checksum {
  let state = CHECKSUM_SEED;
  return {
    addFloat(x: number): void {
      state = appendChecksumFloat(state, x);
    },
    addText(text: string): void {
      for (let i = 0; i < text.length; i++)
        state = appendChecksumFloat(state, text.charCodeAt(i));
    },
    addFloats(xs: Iterable<number>): void {
      for (const x of xs) {
        state = appendChecksumFloat(state, x);
      }
    },
    digest(): number {
      return state;
    },
  };
}

/**
 * One-shot convenience: the digest of `xs` in iteration order.
 *
 * Exactly equivalent to feeding the same values to a {@link createChecksum}
 * hasher.
 *
 * @param xs values to hash, in a deterministic order chosen by the caller
 * @returns the uint32 digest (`2166136261` for an empty sequence)
 * @throws RangeError on a `NaN`, infinite, or out-of-range value
 */
export function hashFloats(xs: Iterable<number>): number {
  const checksum = createChecksum();
  checksum.addFloats(xs);
  return checksum.digest();
}

/** Digest a string’s UTF-16 code units in order, preserving unpaired surrogates. */
export function hashText(text: string): number {
  const checksum = createChecksum();
  checksum.addText(text);
  return checksum.digest();
}
