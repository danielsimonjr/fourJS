import { treeGeometry, type TreeGeometryOptions } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { createTreeMaterial, type TreeBarkOptions } from "./tree-bark.js";

/** Grows an independent native mesh. The caller owns its geometry and generated bark material. A supplied material stays caller-owned. */
export function createTree(
  options: TreeGeometryOptions = {},
  material?: Material,
  bark?: TreeBarkOptions,
): Mesh<Material> {
  const geometry = treeGeometry(options);
  try {
    const tree = new Mesh(
      geometry,
      material ?? createTreeMaterial(geometry, bark),
    );
    tree.name = "Tree";
    return tree;
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}
