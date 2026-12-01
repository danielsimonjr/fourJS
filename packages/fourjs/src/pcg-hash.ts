/** Portable unsigned PCG permutation mapped to the unit interval. */
export function pcgHash(key: number) {
  const state = (Math.imul(key, 747796405) + 2891336453) >>> 0,
    word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737);
  return ((word ^ (word >>> 22)) >>> 0) / 4294967296;
}
