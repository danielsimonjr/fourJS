import { posedPositions } from "./posed-positions.js";
import {
  type UvAtlasMesh,
  unwrapUVs,
  type UvAtlas,
  type UvAtlasOptions,
  type UvAtlasInput,
} from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";

/** A scene atlas pairs each remapped geometry with the mesh that now uses it. */
export interface SceneUvAtlas extends Omit<UvAtlas, "meshes"> {
  meshes: (UvAtlasMesh & { mesh: Mesh<Material> })[];
}
function isMesh(node: Node): node is Mesh<Material> {
  return node instanceof Mesh;
}

/** Builds a shared atlas in the current world-space pose and replaces each triangle mesh's authored geometry on success. */
export function unwrapMeshUVs(
  root: Node,
  options: UvAtlasOptions = {},
): SceneUvAtlas | null {
  resolveWorldTransforms(root);
  const meshes: Mesh<Material>[] = [],
    inputs: UvAtlasInput[] = [];
  root.traverse((node) => {
    if (!isMesh(node) || node.bindGeometry.mode !== "triangles") return;
    const geometry = node.bindGeometry,
      positions = posedPositions(node);
    inputs.push({ geometry, positions, transform: node.transform.worldMatrix });
    meshes.push(node);
  });
  const atlas = unwrapUVs(inputs, options);
  if (!atlas) return null;
  return {
    ...atlas,
    meshes: atlas.meshes.map((entry, i) => {
      const mesh = meshes[i];
      mesh.geometry = entry.geometry;
      return { ...entry, mesh };
    }),
  };
}
