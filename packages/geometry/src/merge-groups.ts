import {
  geometryPrimitiveRange,
  copyGeometryStreams,
  type BufferGeometry,
  type GeometryGroup,
} from "./buffer-geometry.js";
import { requireGroupedIndexTotal } from "./work-limit.js";

function groupedIndices(geometry: BufferGeometry) {
  const spans = geometry.groups
    .map((group) => ({
      ...geometryPrimitiveRange(geometry, group),
      materialIndex: group.materialIndex,
    }))
    .sort((a, b) => a.materialIndex - b.materialIndex || a.start - b.start);
  const source = geometry.indices;
  const Index = geometry.vertexCount > 65535 ? Uint32Array : Uint16Array;
  const total = requireGroupedIndexTotal(
    spans.reduce((sum, span) => sum + span.count, 0),
  );
  const indices = new Index(total);
  const groups: GeometryGroup[] = [];
  let offset = 0;
  for (const span of spans) {
    const previous = groups.at(-1);
    if (previous && previous.materialIndex === span.materialIndex)
      previous.count += span.count;
    else
      groups.push({
        start: offset,
        count: span.count,
        materialIndex: span.materialIndex,
      });
    for (let i = span.start; i < span.start + span.count; i++)
      indices[offset++] = source ? source[i] : i;
  }
  return { indices, groups };
}

/**
 * Reorders visible primitives into one indexed draw group per material.
 * Overlapping groups retain each draw. Gaps and incomplete primitives are omitted.
 * Vertex streams stay in place and the resulting draw range covers the rebuilt index.
 *
 * @throws GeometryWorkLimitError when the groups draw more than
 *   2^26 indices in all.
 */
export function mergeGroups(geometry: BufferGeometry): BufferGeometry {
  if (!geometry.groups.length) return geometry;
  const { indices, groups } = groupedIndices(geometry);
  geometry.indices = indices;
  geometry.clearGroups();
  for (const group of groups)
    geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.setDrawRange(0, Infinity);
  return geometry;
}

/** Extract independent nonindexed geometry for each material represented by complete primitives in the active draw range. */
export function splitGeometryByMaterial(
  geometry: BufferGeometry,
): { materialIndex: number; geometry: BufferGeometry }[] {
  if (geometry.disposed)
    throw new RangeError("Cannot split disposed geometry.");
  const { indices, groups } = groupedIndices(geometry);
  return groups
    .filter((group) => group.count > 0)
    .map((group) => {
      const part = copyGeometryStreams(
        geometry,
        indices.subarray(group.start, group.start + group.count),
      );
      if (geometry.drawRange.instanceCount !== undefined)
        part.drawRange.instanceCount = geometry.drawRange.instanceCount;
      part.instanceTinted = geometry.instanceTinted;
      return { materialIndex: group.materialIndex, geometry: part };
    });
}
