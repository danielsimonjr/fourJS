/** Inclusive sprite sheet range and progression over normalized particle age. */
export interface ParticleSpriteSheet {
  /** Zero-based first cell. */
  readonly start: number;
  /** Zero-based final cell, at least start. */
  readonly end: number;
  /** Traversals per lifetime. Defaults to one. */
  readonly cycles?: number;
  /** Wrap completed traversals. Defaults to true. */
  readonly loop?: boolean;
}

/**
 * Select a sprite sheet cell for a live particle's normalized age. Use with
 * ParticlePool.getNormalizedAge and a custom atlas renderer. Non-looping
 * playback holds the last cell. This does not change the billboard instance layout.
 */
export function particleSpriteCell(
  sheet: ParticleSpriteSheet,
  normalizedAge: number,
): number {
  const { start, end, cycles = 1, loop = true } = sheet;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(end) ||
    end < start
  )
    throw new RangeError(
      "Sprite cells require an increasing range of non-negative integer indices.",
    );
  if (
    !Number.isFinite(cycles) ||
    cycles < 0 ||
    !Number.isFinite(normalizedAge) ||
    normalizedAge < 0 ||
    normalizedAge > 1
  )
    throw new RangeError(
      "Sprite cycles must be finite and non-negative and age must be in [0,1].",
    );
  const progress = normalizedAge * cycles;
  if (!loop && progress >= 1) return end;
  return Math.min(end, start + Math.floor((progress % 1) * (end - start + 1)));
}
