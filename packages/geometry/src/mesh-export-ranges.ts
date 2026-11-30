import {
  geometryPrimitiveRange,
  type BufferGeometry,
  type GeometryGroup,
} from "./buffer-geometry.js";

/** Resolves complete primitives for each submitted group, retaining overlaps and submission order. */
export function meshExportRanges(
  geometry: BufferGeometry,
  groups?: readonly GeometryGroup[],
): GeometryGroup[] {
  if (!groups) {
    const range = geometryPrimitiveRange(geometry);
    return range.count ? [{ ...range, materialIndex: 0 }] : [];
  }
  const result: GeometryGroup[] = [];
  for (const group of groups) {
    const range = geometryPrimitiveRange(geometry, group);
    if (range.count)
      result.push({ ...range, materialIndex: group.materialIndex });
  }
  return result;
}
