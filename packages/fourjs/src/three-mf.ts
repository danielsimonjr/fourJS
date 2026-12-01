import type {
  ThreeMfAsset,
  ThreeMfRange,
  ThreeMfTexture,
} from "@fourjs/assets";
import { latticeGeometry } from "./three-mf-lattice.js";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Native instances of the printable 3MF build. Geometry and material arrays are shared by object ID. */
export interface ThreeMfInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<readonly StandardMaterial[]>[];
  /** Detaches the build and releases its geometry, materials and any textures created by the build. */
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
    {
      geometry: BufferGeometry;
      materials: StandardMaterial[];
      lattice?: BufferGeometry;
    }
  >();
  const matrix = new Matrix4();
  let latticeMaterials: StandardMaterial[] | undefined;
  function place(
    geometry: BufferGeometry,
    materials: readonly StandardMaterial[],
    name: string,
    transform: Float32Array,
  ) {
    const mesh = new Mesh(geometry, materials);
    mesh.name = name;
    mesh.transform.matrixAutoUpdate = false;
    mesh.transform.setLocalMatrix(matrix.fromArray(transform));
    meshes.push(mesh);
    scene.add(mesh);
  }
  function surface(span: ThreeMfRange, colors?: "opaque" | "alpha") {
    const plainColors = span.propertyId === undefined ? colors : undefined;
    const key =
      String(span.propertyId) +
      "/" +
      String(span.materialIndex) +
      "/" +
      plainColors;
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
      vertexColors: table?.kind === "color" || !!plainColors,
      flatShading: true,
      metalness: metallic?.metalness ?? 0,
      roughness: metallic?.roughness ?? 1,
      transparent: color
        ? color[3] < 1
        : plainColors === "alpha" || !!table?.colors.some((c) => c[3] < 1),
    });
    surfaces.set(key, material);
    return material;
  }
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const { geometry, lattice } of resources.values()) {
      geometry.dispose();
      lattice?.dispose();
    }
    for (const material of surfaces.values()) material.dispose();
    latticeMaterials?.[0].dispose();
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
        if (record.lattice) shared.lattice = latticeGeometry(record.lattice);
        geometry.computeVertexNormals();
        const slots = new Map<StandardMaterial, number>();
        const colors = record.geometry.vertexColors
          ? record.geometry.colors
          : undefined;
        const plainColors =
          colors &&
          record.geometry.ranges.some((r) => r.propertyId === undefined)
            ? colors.some((v, i) => i % 4 === 3 && v < 1)
              ? "alpha"
              : "opaque"
            : undefined;
        for (const span of record.geometry.ranges) {
          const material = surface(span, plainColors);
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
      if (!shared.lattice || shared.geometry.drawCount)
        place(
          shared.geometry,
          shared.materials,
          record.name,
          instance.transform,
        );
      if (shared.lattice) {
        latticeMaterials ??= [
          new StandardMaterial({ metalness: 0, roughness: 0.25 }),
        ];
        place(
          shared.lattice,
          latticeMaterials,
          record.name,
          instance.transform,
        );
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, meshes, dispose };
}
