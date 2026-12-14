/** Vertical overlap of a pixel and the unit square, in pixels. */
export function expectedCoverage(row) {
  const distance = Math.abs(row - 31);
  return Math.max(0, Math.min(1, 10.5 - distance));
}
