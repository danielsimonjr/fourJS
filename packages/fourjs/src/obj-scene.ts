import { exportObj, type ObjMesh } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";

function isRenderable(node: Node): node is Renderable<Material> {
  return node instanceof Renderable;
}

/** Exports a native subtree's authored triangles, line segments and points in world coordinates.
 * Material references default to native material IDs. Supply a name resolver to match an external MTL library.
 */
export function exportMeshSceneObj(
  root: Node,
  materialName: (material: Material) => string = (material) => material.id,
): string {
  resolveWorldTransforms(root);
  const objects: ObjMesh[] = [];
  root.traverse((node) => {
    if (isRenderable(node)) {
      objects.push({
        geometry: node instanceof Mesh ? node.bindGeometry : node.geometry,
        objectName: node.name,
        material: materialName(node.material),
        transform: node.transform.worldMatrix,
      });
    }
  });
  return exportObj(objects);
}
