import {
  geometryPrimitiveRange,
  type BufferGeometry,
  type GeometryGroup,
} from "./buffer-geometry.js";
import { requireGroupedIndexTotal } from "./work-limit.js";

/**
 * Resolves complete primitives for each submitted group, retaining overlaps and submission order.
 *
 * @throws GeometryWorkLimitError when the groups draw more than 2^26 indices in all.
 */
export function meshExportRanges(
  geometry: BufferGeometry,
  groups?: readonly GeometryGroup[],
): GeometryGroup[] {
  if (!groups) {
    const range = geometryPrimitiveRange(geometry);
    return range.count ? [{ ...range, materialIndex: 0 }] : [];
  }
  const result: GeometryGroup[] = [];
  let total = 0;
  for (const group of groups) {
    const range = geometryPrimitiveRange(geometry, group);
    if (range.count) {
      result.push({ ...range, materialIndex: group.materialIndex });
      // Exporters write every group's indices, so overlapping groups add up.
      total = requireGroupedIndexTotal(total + range.count);
    }
  }
  return result;
}
