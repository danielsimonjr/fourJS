import { exportDrawGroups } from "./export-draw-groups.js";
import {
  exportPly,
  type PlyFormat,
  type PlyMesh,
  type PlyExportOptions,
} from "@fourjs/geometry";
import { Mesh, Renderable } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";

/** Writes authored mesh vertices in world coordinates. A subtree containing point draws exports as a point cloud. */
export function exportMeshScenePly(
  root: Node,
  format?: "ascii",
  options?: PlyExportOptions,
): string;
export function exportMeshScenePly(
  root: Node,
  format: Exclude<PlyFormat, "ascii">,
  options?: PlyExportOptions,
): ArrayBuffer;
export function exportMeshScenePly(
  root: Node,
  format: PlyFormat,
  options?: PlyExportOptions,
): string | ArrayBuffer;
export function exportMeshScenePly(
  root: Node,
  format: PlyFormat = "ascii",
  options: PlyExportOptions = {},
): string | ArrayBuffer {
  resolveWorldTransforms(root);
  const meshes: PlyMesh[] = [];
  root.traverse((node) => {
    if (!(node instanceof Renderable)) return;
    const geometry = node instanceof Mesh ? node.bindGeometry : node.geometry;
    if (geometry.mode !== "lines")
      meshes.push({
        geometry,
        groups: exportDrawGroups(geometry, node.material),
        transform: node.transform.worldMatrix,
      });
  });
  return exportPly(meshes, format, options);
}
