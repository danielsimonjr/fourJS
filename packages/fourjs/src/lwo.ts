import type { LwoAsset } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
/** Native LightWave layer groups and their owned mesh resources. */
export interface LwoInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}
/** Instantiates LightWave geometry while retaining each layer's local rotation and scaling pivot. */
export function instantiateLwo(asset: LwoAsset): LwoInstance {
  const scene = new Group(),
    groups = new Map<number, Group>(),
    meshes: Mesh<StandardMaterial>[] = [],
    geometries: BufferGeometry[] = [],
    materials = new Map<string, StandardMaterial>();
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) m.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials.values()) m.dispose();
  }
  try {
    for (const layer of asset.layers) {
      const group = new Group();
      group.name = layer.name;
      group.transform.pivot.set(...layer.pivot);
      groups.set(layer.id, group);
      for (const part of layer.primitives) {
        const g = new BufferGeometry(part);
        geometries.push(g);
        if (part.mode === "triangles") g.computeVertexNormals();
        let material = materials.get(part.surface);
        if (!material) {
          const c = asset.surfaces.get(part.surface) ?? [1, 1, 1];
          material = new StandardMaterial({ baseColor: [c[0], c[1], c[2], 1] });
          materials.set(part.surface, material);
        }
        const mesh = new Mesh(g, material);
        mesh.name = part.surface;
        group.add(mesh);
        meshes.push(mesh);
      }
    }
    for (const layer of asset.layers) {
      const parent =
        layer.parent === undefined ? scene : groups.get(layer.parent)!;
      parent.add(groups.get(layer.id)!);
    }
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, dispose };
}
