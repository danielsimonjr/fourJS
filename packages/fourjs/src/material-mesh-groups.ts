import {
  geometryPrimitiveRange,
  splitGeometryByMaterial,
  type BufferGeometry,
} from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Build one editable mesh per material slot referenced by the geometry's active draw groups. Children own separate geometry and share the supplied materials. */
export function createMeshesFromMaterialGroups(
  geometry: BufferGeometry,
  materials: readonly Material[],
): Group {
  for (const group of geometry.groups)
    if (
      !materials[group.materialIndex] &&
      geometryPrimitiveRange(geometry, group).count
    )
      throw new RangeError(`Missing material for slot ${group.materialIndex}.`);
  const group = new Group();
  for (const part of splitGeometryByMaterial(geometry))
    group.add(new Mesh(part.geometry, materials[part.materialIndex]));
  return group;
}

/** Layer materials over a complete geometry using one mesh per material, all sharing the original geometry. */
export function createMultiMaterialObject(
  geometry: BufferGeometry,
  materials: readonly Material[],
): Group {
  const group = new Group();
  for (const material of materials) group.add(new Mesh(geometry, material));
  return group;
}
