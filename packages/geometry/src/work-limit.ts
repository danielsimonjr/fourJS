/**
 * Thrown when one geometry operation would need more work than its limit
 * allows (§85). Filling and triangulating compare points in pairs, so a path
 * with very many points, or with many edges that cross, could otherwise run
 * for minutes. Split the shape, or pass a larger flattening tolerance.
 */
export class GeometryWorkLimitError extends RangeError {
  override readonly name = "GeometryWorkLimitError";
}
