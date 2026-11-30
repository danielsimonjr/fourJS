import type {
  ThreeMfAsset,
  ThreeMfRange,
  ThreeMfTexture,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Native instances of the printable 3MF build. Geometry and material arrays are shared by object ID. */
export interface ThreeMfInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<readonly StandardMaterial[]>[];
  /** Detaches the build and releases owned geometry and materials. Resolved textures are borrowed. */
  dispose(): void;
}

/** Builds printable 3MF instances in metres, with baked component transforms and per-face material groups. */
export function instantiateThreeMf(
  asset: ThreeMfAsset,
  resolveTexture?: (resource: ThreeMfTexture) => MaterialTexture,
): ThreeMfInstance {
  const scene = new Group();
  const meshes: Mesh<readonly StandardMaterial[]>[] = [];
  const objects = new Map(asset.objects.map((object) => [object.id, object]));
  const properties = new Map(
    asset.properties.map((table) => [table.id, table]),
  );
  const textures = new Map(
    asset.textures.map((texture) => [texture.id, texture]),
  );
  const maps = new Map<number, MaterialTexture>();
  const surfaces = new Map<string, StandardMaterial>();
  const resources = new Map<
    number,
    { geometry: BufferGeometry; materials: StandardMaterial[] }
  >();
  const matrix = new Matrix4();
  function surface(span: ThreeMfRange) {
    const key = String(span.propertyId) + "/" + String(span.materialIndex);
    const existing = surfaces.get(key);
    if (existing) return existing;
    const table =
      span.propertyId === undefined
        ? undefined
        : properties.get(span.propertyId);
    const color =
      table?.kind === "base"
        ? table.colors[span.materialIndex ?? 0]
        : undefined;
    let map: MaterialTexture | undefined;
    if (table?.textureId !== undefined) {
      const id = table.textureId;
      map = maps.get(id);
      if (!map) {
        const texture = textures.get(id);
        if (!texture || !resolveTexture)
          throw new Error("3MF texture requires a texture resolver: " + id);
        map = resolveTexture(texture);
        maps.set(id, map);
      }
    }
    const metallic = table?.metallicDisplay?.get(span.materialIndex ?? 0);
    const material = new StandardMaterial({
      baseColor: color
        ? [color[0], color[1], color[2], color[3]]
        : [1, 1, 1, 1],
      map,
      vertexColors: table?.kind === "color",
      flatShading: true,
      metalness: metallic?.metalness ?? 0,
      roughness: metallic?.roughness ?? 1,
      transparent: color ? color[3] < 1 : !!table?.colors.some((c) => c[3] < 1),
    });
    surfaces.set(key, material);
    return material;
  }
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const { geometry } of resources.values()) geometry.dispose();
    for (const material of surfaces.values()) material.dispose();
  }
  try {
    for (const instance of asset.instances) {
      const record = objects.get(instance.objectId);
      if (!record?.geometry)
        throw new Error("Missing 3MF build geometry: " + instance.objectId);
      let shared = resources.get(record.id);
      if (!shared) {
        const geometry = new BufferGeometry(record.geometry);
        const materials: StandardMaterial[] = [];
        shared = { geometry, materials };
        resources.set(record.id, shared);
        geometry.computeVertexNormals();
        const slots = new Map<StandardMaterial, number>();
        for (const span of record.geometry.ranges) {
          const material = surface(span);
          let slot = slots.get(material);
          if (slot === undefined) {
            slot = materials.length;
            materials.push(material);
            slots.set(material, slot);
          }
          geometry.addGroup(span.firstIndex, span.indexCount, slot);
        }
        if (materials.length === 0)
          materials.push(surface({ firstIndex: 0, indexCount: 0 }));
      }
      const mesh = new Mesh(shared.geometry, shared.materials);
      mesh.name = record.name;
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(matrix.fromArray(instance.transform));
      meshes.push(mesh);
      scene.add(mesh);
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, meshes, dispose };
}
