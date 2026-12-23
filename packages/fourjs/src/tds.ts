import { Matrix3, Matrix4, Vector3 } from "@fourjs/math";
import type { TdsAsset, TdsMaterial, TdsMap, TdsMesh } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import {
  createClassicLightingMaterial,
  type ClassicLightingOptions,
  type MaterialTexture,
  type NodeMaterial,
} from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** The caller owns any texture handles returned for a file reference. */
export type TdsTextureResolver = (
  map: TdsMap,
  slot: keyof TdsMaterial["maps"],
) => MaterialTexture | null;

/** Native scene and the renderable meshes owned by the imported instance. */
export interface TdsInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<NodeMaterial>[];
  /** Detaches the scene and releases the instance's geometries and materials. */
  dispose(): void;
}
function surface(
  source: TdsMaterial | undefined,
  resolve?: TdsTextureResolver,
) {
  const opacity = source?.opacity ?? 1;
  const coordinates: NonNullable<ClassicLightingOptions["textureCoordinates"]> =
    {};
  function binding(
    slot: keyof TdsMaterial["maps"],
    sampler: "map" | "bumpMap" | "alphaMap" | "specularMap",
  ) {
    const map = source?.maps[slot];
    if (!map?.name) return;
    const texture = resolve?.(map, slot);
    if (!texture) return;
    coordinates[sampler] = {
      matrix: new Matrix3().setUvTransform(
        ...map.offset,
        ...map.scale,
        0,
        0,
        0,
      ),
    };
    return texture;
  }
  const map = binding("diffuse", "map"),
    specularMap = binding("specular", "specularMap"),
    bumpMap = binding("bump", "bumpMap"),
    alphaMap = binding("opacity", "alphaMap");
  return createClassicLightingMaterial({
    model: "phong",
    color: source?.diffuse,
    specular: source?.specular,
    shininess: source?.shininess,
    side: source?.doubleSided ? "double" : "front",
    opacity,
    transparent: opacity < 1 || !!alphaMap || source?.additive === true,
    blendMode: source?.additive ? "additive" : "normal",
    map,
    specularMap,
    bumpMap,
    alphaMap,
    textureCoordinates: coordinates,
  });
}

/** Rebase file-space coordinates on the authored 3DS mesh frame, swapping the frame's Y/Z basis as the 3DS reader does. */
function localPositions(object: TdsMesh, group: Group) {
  const f = object.localFrame;
  if (!f) return object.positions;
  const matrix = new Matrix4().set(
    f[0],
    f[6],
    f[3],
    f[9],
    f[2],
    f[8],
    f[5],
    f[11],
    f[1],
    f[7],
    f[4],
    f[10],
    0,
    0,
    0,
    1,
  );
  const determinant = matrix.determinant();
  if (!Number.isFinite(determinant) || determinant === 0)
    return object.positions;
  const inverse = matrix.clone().invert(),
    v = new Vector3();
  const positions = new Float32Array(object.positions.length);
  for (let i = 0; i < positions.length; i += 3)
    v.fromArray(object.positions, i)
      .applyMatrix4(inverse)
      .toArray(positions, i);
  if (!positions.every(Number.isFinite))
    throw new RangeError("3DS mesh frame exceeds finite Float32 coordinates.");
  matrix.decompose(group.position, group.rotation, group.scale, true);
  group.transform.updateLocalMatrix();
  // A sheared file matrix cannot be reconstructed from editable TRS channels.
  if (
    !group.transform.localMatrix.elements.every(
      (v, i) =>
        Math.abs(v - matrix.elements[i]) <=
        1e-7 * Math.max(1, Math.abs(v), Math.abs(matrix.elements[i])),
    )
  ) {
    group.transform.matrixAutoUpdate = false;
    group.transform.setLocalMatrix(matrix);
  }
  return positions;
}

function wireEdges(source: BufferGeometry) {
  const count = source.indices?.length ?? source.positions.length / 3;
  const indices = new Uint32Array(count * 2);
  for (let i = 0; i < count; i += 3) {
    const a = source.indices?.[i] ?? i,
      b = source.indices?.[i + 1] ?? i + 1,
      c = source.indices?.[i + 2] ?? i + 2;
    indices.set([a, b, b, c, c, a], i * 2);
  }
  return new BufferGeometry({
    mode: "lines",
    positions: source.positions,
    uvs: source.uvs,
    normals: source.normals,
    indices,
  });
}
/** Face visits allowed while averaging smoothing-group normals for one mesh. */
const MAXIMUM_SMOOTHING_WORK = 1 << 22;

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
  // One pass over a vertex's faces per distinct mask; a fan whose faces all
  // carry different masks would otherwise cost the square of its size.
  let work = MAXIMUM_SMOOTHING_WORK;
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
        const around = adjacent.get(vertex)!;
        if ((work -= around.length) < 0)
          throw new RangeError(
            "3DS smoothing groups exceed the normal computation limit.",
          );
        for (const other of around)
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
    meshes: Mesh<NodeMaterial>[] = [],
    geometries: BufferGeometry[] = [],
    materials = new Map<string, NodeMaterial>();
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
      const positions = localPositions(object, group);
      const base = new BufferGeometry({
        positions,
        indices: object.indices,
        uvs: object.uvs,
      });
      geometries.push(base);
      const corners =
        object.smoothingGroups &&
        smoothingNormals({ ...object, positions }, object.smoothingGroups);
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
        const drawable = records.get(range.material)?.wireframe
          ? wireEdges(g)
          : g;
        if (drawable !== g) geometries.push(drawable);
        const m = new Mesh(drawable, material);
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
