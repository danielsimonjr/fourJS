import type { BufferGeometry } from "../../geometry.js";
import type { Material } from "../../material.js";
import { Mesh } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";
import { mergeGeometries } from "./BufferGeometryUtils.js";

/** LDraw scene batching utility merging meshes sharing a material into consolidated draws. */
export class LDrawUtils {
  static mergeObject(object: Object3D): Group {
    object.updateMatrixWorld(true);
    const byMaterial = new Map<Material, BufferGeometry[]>();
    const extras: Object3D[] = [];

    object.traverse((child) => {
      if (child instanceof Mesh && child.geometry) {
        const mat = Array.isArray(child.material)
          ? child.material[0]
          : child.material;
        if (!mat) return;
        const cloned = child.geometry.clone();
        cloned.applyMatrix4(child.matrixWorld);
        let list = byMaterial.get(mat);
        if (!list) byMaterial.set(mat, (list = []));
        list.push(cloned);
      } else if (child !== object && child.children.length === 0) {
        extras.push(child);
      }
    });

    const result = new Group();
    result.name = object.name;
    for (const [material, geometries] of byMaterial) {
      const merged =
        geometries.length === 1
          ? geometries[0]
          : mergeGeometries(geometries, false);
      if (merged) {
        result.add(new Mesh(merged, material));
      }
      if (geometries.length > 1) {
        for (const g of geometries) g.dispose();
      }
    }
    for (const extra of extras) result.add(extra.clone());
    return result;
  }
}
