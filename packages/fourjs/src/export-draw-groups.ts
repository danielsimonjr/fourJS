import type { BufferGeometry, GeometryGroup } from "@fourjs/geometry";

/** Selects authored groups having a bound material slot; scalar materials submit the full draw range. */
export function exportDrawGroups(
  geometry: BufferGeometry,
  material: unknown,
): readonly GeometryGroup[] | undefined {
  if (!Array.isArray(material)) return undefined;
  return geometry.groups.filter((group) =>
    Boolean(material[group.materialIndex]),
  );
}
