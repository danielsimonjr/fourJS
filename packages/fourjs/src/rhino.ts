import type { RhinoAsset } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Constructs native layer and object groups in Rhino model coordinates and owns their draw resources. */
export function instantiateRhino(asset: RhinoAsset) {
  const scene = new Group(),
    meshes: Mesh<StandardMaterial | UnlitMaterial>[] = [];
  const layers = new Map(asset.layers.map((layer) => [layer.id, new Group()]));
  const indices = new Map<number, Group>();
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
  try {
    for (const layer of asset.layers) {
      const group = layers.get(layer.id)!;
      group.name = layer.name;
      group.visible = layer.visible;
      (layers.get(layer.parentId) ?? scene).add(group);
      indices.set(layer.index, group);
    }
    for (const obj of asset.objects) {
      const group = new Group();
      group.name = obj.name;
      group.visible = obj.visible;
      (indices.get(obj.layerIndex) ?? scene).add(group);
      for (const p of obj.primitives) {
        const geometry = new BufferGeometry(p);
        if (p.mode === "triangles" && !p.normals)
          geometry.computeVertexNormals();
        const color = p.colors ? ([1, 1, 1, 1] as const) : obj.color;
        const material =
          p.mode === "points"
            ? new UnlitMaterial({ color, vertexColors: !!p.colors })
            : new StandardMaterial({
                baseColor: color,
                vertexColors: !!p.colors,
                metalness: 0,
              });
        const mesh = new Mesh<StandardMaterial | UnlitMaterial>(
          geometry,
          material,
        );
        mesh.name = obj.name;
        group.add(mesh);
        meshes.push(mesh);
      }
    }
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, dispose };
}
