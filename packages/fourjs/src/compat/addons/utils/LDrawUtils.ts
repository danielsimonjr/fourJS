import type { BufferGeometry } from "../../geometry.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";
import { mergeGeometries } from "./BufferGeometryUtils.js";

/** LDraw scene batching utility merging meshes sharing a material into consolidated draws. */
export class LDrawUtils {
  static mergeObject(object: Object3D): Group {
    object.updateWorldMatrix(true, true);
    const byMaterial = new Map<MeshSurface, BufferGeometry[]>();
    const extras: Object3D[] = [];
    const result = new Group();
    result.name = object.name;

    object.traverseVisible((child) => {
      if (child instanceof Mesh && child.constructor === Mesh) {
        const mesh = child as Mesh<BufferGeometry, MeshSurface>;
        const { geometry, material } = mesh;
        const cloned = geometry.clone();
        cloned.applyMatrix4(child.matrixWorld);
        const { start, count } = cloned.drawRange;
        const available = cloned.index?.count ?? cloned.native.vertexCount;
        if (start !== 0 || count < available) {
          result.add(new Mesh(cloned, material));
          return;
        }
        let list = byMaterial.get(material);
        if (!list) byMaterial.set(material, (list = []));
        list.push(cloned);
      } else if (child !== object && child.children.length === 0) {
        extras.push(child);
      }
    });

    for (const [material, geometries] of byMaterial) {
      const merged =
        geometries.length === 1
          ? geometries[0]
          : mergeGeometries(geometries, false);
      if (merged) {
        result.add(new Mesh(merged, material));
        if (geometries.length > 1) {
          for (const geometry of geometries) geometry.dispose();
        }
      } else {
        for (const geometry of geometries)
          result.add(new Mesh(geometry, material));
      }
    }
    for (const extra of extras) {
      const copy = extra.clone(false);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(extra.matrixWorld);
      result.add(copy);
    }
    return result;
  }
}
