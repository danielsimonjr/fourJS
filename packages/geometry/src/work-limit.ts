/**
 * Thrown when one geometry operation would need more work than its limit
 * allows (§85). Filling and triangulating compare points in pairs, so a path
 * with very many points, or with many edges that cross, could otherwise run
 * for minutes. Split the shape, or pass a larger flattening tolerance.
 */
export class GeometryWorkLimitError extends RangeError {
  override readonly name = "GeometryWorkLimitError";
}

/**
 * The most indices the groups of one geometry may draw in all before an
 * operation that copies each group's indices refuses it (§85). Groups may
 * overlap, and each draws its own copy of the indices it covers, so a geometry
 * with very many groups over the same range would otherwise need
 * groups × indices of memory.
 */
export const MAXIMUM_GROUPED_INDICES = 2 ** 26;

/** Refuses a total above {@link MAXIMUM_GROUPED_INDICES}. */
export function requireGroupedIndexTotal(total: number): number {
  if (!(total <= MAXIMUM_GROUPED_INDICES)) {
    throw new GeometryWorkLimitError(
      `The geometry's groups draw ${String(total)} indices in all, above the limit of ` +
        `${String(MAXIMUM_GROUPED_INDICES)}; too many groups overlap (§85).`,
    );
  }
  return total;
}
