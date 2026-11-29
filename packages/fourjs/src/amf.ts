import type { AmfAsset } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Scene subtree and its owned native surfaces. Releasing it detaches the root and disposes its GPU resources. */
export interface AmfInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}

/** Creates a named group per AMF object and a shaded mesh per volume. Coordinates are in metres. */
export function instantiateAmf(asset: AmfAsset): AmfInstance {
  const scene = new Group();
  scene.name = asset.name;
  const meshes: Mesh<StandardMaterial>[] = [],
    geometries: BufferGeometry[] = [],
    materials: StandardMaterial[] = [];
  function dispose(): void {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }
  try {
    for (const record of asset.objects) {
      const group = new Group();
      group.name = record.name;
      scene.add(group);
      for (const volume of record.volumes) {
        const g = new BufferGeometry(volume);
        geometries.push(g);
        if (!g.normals) g.computeVertexNormals();
        const m = new StandardMaterial({
          baseColor: volume.colors ? [1, 1, 1, 1] : volume.color,
          vertexColors: !!volume.colors,
          metalness: 0,
          roughness: 1,
          transparent: volume.colors
            ? volume.colors.some((v, i) => i % 4 === 3 && v < 1)
            : volume.color[3] < 1,
        });
        materials.push(m);
        const mesh = new Mesh(g, m);
        mesh.name = volume.name;
        meshes.push(mesh);
        group.add(mesh);
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, meshes, dispose };
}
