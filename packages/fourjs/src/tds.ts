import { Vector3 } from "@fourjs/math";
import type { TdsAsset, TdsMaterial, TdsMap, TdsMesh } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** The caller owns any texture handles returned for a file reference. */
export type TdsTextureResolver = (
  map: TdsMap,
  slot: "diffuse" | "specular",
) => MaterialTexture | null;

/** Native scene and the renderable meshes owned by the imported instance. */
export interface TdsInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  /** Detaches the scene and releases the instance's geometries and materials. */
  dispose(): void;
}
function surface(
  source: TdsMaterial | undefined,
  resolve?: TdsTextureResolver,
) {
  const color = source?.diffuse ?? [1, 1, 1],
    opacity = source?.opacity ?? 1;
  const map = source?.maps.diffuse,
    specular = source?.maps.specular;
  return new StandardMaterial({
    baseColor: [color[0], color[1], color[2], opacity],
    metalness: 0,
    roughness: Math.sqrt(2 / (2 + Math.max(0, source?.shininess ?? 0))),
    specularColor: source?.specular,
    transparent: opacity < 1 || source?.additive === true,
    blendMode: source?.additive ? "additive" : "normal",
    map: map && resolve?.(map, "diffuse"),
    specularColorMap: specular && resolve?.(specular, "specular"),
    textureTransforms: {
      map: map && { offset: map.offset, repeat: map.scale },
      specularColorMap: specular && {
        offset: specular.offset,
        repeat: specular.scale,
      },
    },
  });
}
/** Computes per-corner normals for overlapping 3DS smoothing masks, including hard faces with mask zero. */
function smoothingNormals(object: TdsMesh, masks: Uint32Array): Float32Array {
  const indices = object.indices,
    positions = object.positions,
    faces: Vector3[] = [],
    adjacent = new Map<number, number[]>();
  const normalCache = new Map<number, Map<number, Vector3>>();
  const point = (index: number) =>
    new Vector3(
      positions[3 * index],
      positions[3 * index + 1],
      positions[3 * index + 2],
    );
  for (let offset = 0; offset < indices.length; offset += 3) {
    const [i, j, k] = indices.subarray(offset, offset + 3),
      a = point(i);
    faces.push(point(j).sub(a).cross(point(k).sub(a)));
    for (const vertex of [i, j, k]) {
      const list = adjacent.get(vertex);
      if (list) list.push(offset / 3);
      else adjacent.set(vertex, [offset / 3]);
    }
  }
  const out = new Float32Array(indices.length * 3);
  for (let offset = 0; offset < indices.length; offset++) {
    const face = Math.floor(offset / 3),
      mask = masks[face],
      vertex = indices[offset];
    let normal: Vector3;
    if (!mask) normal = faces[face].clone().normalize();
    else {
      let cache = normalCache.get(vertex);
      if (!cache) {
        cache = new Map();
        normalCache.set(vertex, cache);
      }
      const previous = cache.get(mask);
      if (previous) normal = previous;
      else {
        normal = new Vector3();
        for (const other of adjacent.get(vertex)!)
          if ((masks[other] & mask) !== 0) normal.add(faces[other]);
        normal.normalize();
        cache.set(mask, normal);
      }
    }
    out[offset * 3] = normal.x;
    out[offset * 3 + 1] = normal.y;
    out[offset * 3 + 2] = normal.z;
  }
  return out;
}
/** Expands just the selected faces, bounding total attribute storage by the index count. */
function faceGeometry(
  base: BufferGeometry,
  indices: Uint16Array,
  normals?: Float32Array,
) {
  function expand(input: Float32Array, components: number) {
    const out = new Float32Array(indices.length * components);
    for (let i = 0; i < indices.length; i++)
      for (let c = 0; c < components; c++)
        out[i * components + c] = input[indices[i] * components + c];
    return out;
  }
  return new BufferGeometry({
    positions: expand(base.positions, 3),
    normals: normals ?? expand(base.normals!, 3),
    uvs: base.uvs && expand(base.uvs, 2),
  });
}
/** Builds a scaled scene with a native shaded surface for each named material range. */
export function instantiateTds(
  asset: TdsAsset,
  resolveTexture?: TdsTextureResolver,
): TdsInstance {
  const scene = new Group(),
    meshes: Mesh<StandardMaterial>[] = [],
    geometries: BufferGeometry[] = [],
    materials = new Map<string, StandardMaterial>();
  const records = new Map(asset.materials.map((m) => [m.name, m]));
  scene.transform.scale.set(
    asset.masterScale,
    asset.masterScale,
    asset.masterScale,
  );
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) m.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials.values()) m.dispose();
  }
  try {
    for (const object of asset.meshes) {
      const group = new Group();
      group.name = object.name;
      scene.add(group);
      if (!object.indices.length) continue;
      const base = new BufferGeometry({
        positions: object.positions,
        indices: object.indices,
        uvs: object.uvs,
      });
      geometries.push(base);
      const corners =
        object.smoothingGroups &&
        smoothingNormals(object, object.smoothingGroups);
      if (!corners) base.computeVertexNormals();
      for (const range of object.groups) {
        let material = materials.get(range.material);
        if (!material) {
          material = surface(records.get(range.material), resolveTexture);
          materials.set(range.material, material);
        }
        const single =
          !corners &&
          range.start === 0 &&
          range.count === object.indices.length;
        const g = single
          ? base
          : faceGeometry(
              base,
              object.indices.subarray(range.start, range.start + range.count),
              corners?.subarray(
                range.start * 3,
                (range.start + range.count) * 3,
              ),
            );
        if (!single) geometries.push(g);
        const m = new Mesh(g, material);
        m.name = range.material;
        group.add(m);
        meshes.push(m);
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, meshes, dispose };
}
