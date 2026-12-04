import { exportObj, type ObjMesh } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";

function isRenderable(node: Node): node is Renderable<Material> {
  return node instanceof Renderable;
}

/** Exports a native subtree's authored triangles, line segments and points in world coordinates.
 * Material references default to native material IDs. A name resolver and material library
 * paths link those references to external MTL definitions.
 *
 * The underlying `exportObj` writer emits `g` group records before the following `o` object
 * record. That ordering keeps r187 `OBJLoader.startObject` from renaming the drawable when
 * both `g` and `o` appear in the same block.
 */
export function exportMeshSceneObj(
  root: Node,
  materialName: (material: Material) => string = (material) => material.id,
  materialLibraries: readonly string[] = [],
): string {
  resolveWorldTransforms(root);
  const objects: ObjMesh[] = [];
  root.traverse((node) => {
    if (isRenderable(node)) {
      objects.push({
        geometry: node instanceof Mesh ? node.bindGeometry : node.geometry,
        objectName: node.name,
        material: Array.isArray(node.material)
          ? (node.material as (Material | undefined)[]).map(
              (slot) => slot && materialName(slot),
            )
          : materialName(node.material),
        transform: node.transform.worldMatrix,
      });
    }
  });
  return exportObj(objects, materialLibraries);
}
