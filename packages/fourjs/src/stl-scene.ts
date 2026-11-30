import { exportDrawGroups } from "./export-draw-groups.js";
import {
  exportAsciiStl,
  exportBinaryStl,
  type StlMesh,
} from "@fourjs/geometry";
import { Mesh, Renderable } from "@fourjs/render";
import type { Material } from "@fourjs/materials";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";
import { posedPositions } from "./posed-positions.js";

function isMesh(node: Node): node is Mesh<Material> {
  return node instanceof Mesh;
}
/** Captures triangle surfaces in the current world-space pose, including bone and morph deformation. */
export function exportMeshSceneStl(root: Node, format?: "ascii"): string;
export function exportMeshSceneStl(root: Node, format: "binary"): ArrayBuffer;
export function exportMeshSceneStl(
  root: Node,
  format: "ascii" | "binary",
): string | ArrayBuffer;
export function exportMeshSceneStl(
  root: Node,
  format: "ascii" | "binary" = "ascii",
): string | ArrayBuffer {
  resolveWorldTransforms(root);
  const meshes: StlMesh[] = [];
  root.traverse((node) => {
    if (!(node instanceof Renderable)) return;
    const geometry = isMesh(node) ? node.bindGeometry : node.geometry;
    if (geometry.mode !== "triangles") return;
    meshes.push({
      geometry,
      groups: exportDrawGroups(geometry, node.material),
      transform: node.transform.worldMatrix,
      positions: isMesh(node) ? posedPositions(node) : undefined,
    });
  });
  return format === "binary" ? exportBinaryStl(meshes) : exportAsciiStl(meshes);
}
