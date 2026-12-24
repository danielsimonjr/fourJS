import { requireHierarchyDepth } from "./hierarchy-limit.js";
import type { VoxAsset } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** A native VOX scene with shared per-model geometry; disposal releases its owned resources. */
export interface VoxInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}
/** Builds visible, palette-colored voxel surfaces and preserves nested transforms and shared model references. */
export function instantiateVox(asset: VoxAsset): VoxInstance {
  const scene = new Group(),
    meshes: Mesh<StandardMaterial>[] = [],
    geometries = new Map<number, BufferGeometry>(),
    materials = new Map<boolean, StandardMaterial>();
  function attach(parent: Group, index: number) {
    const model = asset.models[index];
    let geometry = geometries.get(index);
    if (!geometry) {
      geometry = new BufferGeometry(model);
      geometries.set(index, geometry);
    }
    let material = materials.get(model.transparent);
    if (!material) {
      material = new StandardMaterial({
        baseColor: [1, 1, 1, 1],
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        transparent: model.transparent,
      });
      materials.set(model.transparent, material);
    }
    const mesh = new Mesh(geometry, material);
    parent.add(mesh);
    meshes.push(mesh);
  }
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const geometry of geometries.values()) geometry.dispose();
    for (const material of materials.values()) material.dispose();
  }
  try {
    if (!asset.nodes.length) {
      for (let i = 0; i < asset.models.length; i++) attach(scene, i);
    } else {
      const groups = new Map<number, Group>();
      // Measured before linking, since each attachment walks to the root.
      const records = new Map(asset.nodes.map((node) => [node.id, node]));
      const pending = asset.roots.map((id) => ({ id, depth: 1 }));
      let measured = 0;
      while (pending.length) {
        const { id, depth } = pending.pop()!;
        requireHierarchyDepth(depth, "VOX node");
        if (++measured > asset.nodes.length)
          throw new RangeError("VOX scene graph is not a tree.");
        for (const child of records.get(id)?.children ?? [])
          pending.push({ id: child, depth: depth + 1 });
      }
      for (const node of asset.nodes) {
        const group = new Group();
        group.name = node.name;
        group.visible = !node.hidden;
        if (node.matrix) {
          const matrix = new Matrix4();
          matrix.elements.set(node.matrix);
          group.transform.matrixAutoUpdate = false;
          group.transform.setLocalMatrix(matrix);
        }
        groups.set(node.id, group);
        for (const model of node.models) attach(group, model);
      }
      for (const node of asset.nodes) {
        const parent = groups.get(node.id)!;
        for (const child of node.children) parent.add(groups.get(child)!);
      }
      for (const id of asset.roots) scene.add(groups.get(id)!);
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, meshes, dispose };
}
