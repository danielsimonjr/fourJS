import { exportMeshHierarchyGlb, type GlbMeshNode } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

/** Exports the mesh geometry, morph weights, names and local transforms of a native subtree.
 * Uses glTF's default material. Materials, lights, cameras, skins and animation clips are
 * outside this geometry-only export. Non-mesh nodes preserve their transform and children.
 */
export function exportMeshSceneGlb(root: Node): ArrayBuffer {
  const ordered: Node[] = [root];
  const nodes: GlbMeshNode[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i];
    const children: number[] = [];
    for (const child of node.children) {
      children.push(ordered.length);
      ordered.push(child);
    }
    node.transform.updateLocalMatrix();
    if (node instanceof Mesh && node.skeleton)
      throw new RangeError("Skinned mesh export requires a scene skeleton.");
    nodes.push({
      name: node.name || undefined,
      geometry: node instanceof Mesh ? node.bindGeometry : undefined,
      weights:
        node instanceof Mesh && node.morphTargetWeights
          ? Array.from(node.morphTargetWeights)
          : undefined,
      matrix: Array.from(node.transform.localMatrix.elements),
      children,
    });
  }
  return exportMeshHierarchyGlb(nodes, [0]);
}
