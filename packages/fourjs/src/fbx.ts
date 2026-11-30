import type {
  FbxAsset,
  FbxModel,
  FbxTransform,
  FbxTexture,
  FbxTextureSlot,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  type MaterialTexture,
  type StandardMaterialOptions,
} from "@fourjs/materials";
import { srgbToLinear, Matrix4, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

const zero = [0, 0, 0] as const,
  one = [1, 1, 1] as const;
const orders = ["ZYX", "YZX", "XZY", "ZXY", "YXZ", "XYZ", "ZYX"] as const;
type Triple = readonly [number, number, number];
const translate = (v: Triple = zero) => new Matrix4().makeTranslation(...v);
const scale = (v: Triple = one) => new Matrix4().makeScale(...v);
function rotate(v: Triple = zero, order = 0) {
  const rad = Math.PI / 180;
  return new Matrix4().makeRotationFromEuler({
    x: v[0] * rad,
    y: v[1] * rad,
    z: v[2] * rad,
    order: orders[order],
  });
}
function geometric(t: FbxTransform) {
  const v = t.vectors;
  return translate(v.get("GeometricTranslation"))
    .multiply(rotate(v.get("GeometricRotation"), t.rotationOrder))
    .multiply(scale(v.get("GeometricScaling")));
}
function localMatrix(
  t: FbxTransform,
  parentLocal: Matrix4,
  parentWorld: Matrix4,
) {
  const v = t.vectors;
  const rotation = rotate(v.get("PreRotation"))
    .multiply(rotate(v.get("Lcl Rotation"), t.rotationOrder))
    .multiply(rotate(v.get("PostRotation")).invert());
  const scaling = scale(v.get("Lcl Scaling")),
    rp = translate(v.get("RotationPivot")),
    sp = translate(v.get("ScalingPivot"));
  const pivoted = translate(v.get("Lcl Translation"))
    .multiply(translate(v.get("RotationOffset")))
    .multiply(rp)
    .multiply(rotation)
    .multiply(rp.clone().invert())
    .multiply(translate(v.get("ScalingOffset")))
    .multiply(sp)
    .multiply(scaling)
    .multiply(sp.clone().invert());
  const parentRotation = new Matrix4().extractRotation(parentWorld),
    parentLinear = parentWorld.clone().setPosition(0, 0, 0);
  const inheritedScale = parentRotation.clone().invert().multiply(parentLinear);
  const globalLinear = parentRotation.clone();
  if (t.inheritType === 1)
    globalLinear.multiply(inheritedScale).multiply(rotation);
  else {
    if (t.inheritType === 2) {
      const s = new Vector3().setFromMatrixScale(parentLocal);
      inheritedScale.multiply(new Matrix4().makeScale(s.x, s.y, s.z).invert());
    }
    globalLinear.multiply(rotation).multiply(inheritedScale);
  }
  globalLinear.multiply(scaling);
  const origin = new Vector3()
    .setFromMatrixPosition(pivoted)
    .applyMatrix4(parentWorld);
  return parentWorld
    .clone()
    .invert()
    .multiply(globalLinear.setPosition(origin));
}
/** Native static FBX model groups, shared mesh definitions and their owned draw resources. */
export interface FbxInstance {
  readonly scene: Group;
  readonly models: ReadonlyMap<string, Group>;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  readonly materials: ReadonlyMap<string, StandardMaterial>;
  dispose(): void;
}
/** Builds FBX scene hierarchy with pivoted local transforms and geometry-only transforms. */
export function instantiateFbx(
  asset: FbxAsset,
  resolveTexture?: (
    texture: FbxTexture,
    slot: FbxTextureSlot,
  ) => MaterialTexture | null,
): FbxInstance {
  const scene = new Group(),
    models = new Map<string, Group>(),
    geometries = new Map<
      string,
      { slot: number; geometry: BufferGeometry }[]
    >(),
    owned = new Set<BufferGeometry>(),
    meshes: Mesh<StandardMaterial>[] = [];
  const fallback = srgbToLinear(0.8);
  const material = new StandardMaterial({
    baseColor: [fallback, fallback, fallback, 1],
    roughness: 0.25,
    vertexColors: true,
  });
  const materials = new Map<string, StandardMaterial>();
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const g of owned) g.dispose();
    material.dispose();
    for (const m of materials.values()) m.dispose();
  }
  function attach(
    parent: Group,
    id: string,
    matrix: Matrix4,
    bindings: readonly string[] = [],
  ) {
    for (const { slot, geometry } of geometries.get(id)!) {
      const mesh = new Mesh(
        geometry,
        materials.get(bindings[Math.max(0, slot)]) ?? material,
      );
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(matrix);
      mesh.name = parent.name;
      parent.add(mesh);
      meshes.push(mesh);
    }
  }
  try {
    for (const surface of asset.materials.values()) {
      const [r, g, b] = surface.emissive,
        w = surface.emissiveIntensity,
        lambert = surface.shading === "lambert";
      const textures: StandardMaterialOptions = {};
      const transforms: Partial<
        Record<
          FbxTextureSlot,
          {
            offset: readonly [number, number];
            repeat: readonly [number, number];
          }
        >
      > = {};
      for (const [slot, descriptor] of asset.textureBindings.get(surface.id) ??
        []) {
        textures[slot] = resolveTexture?.(descriptor, slot) ?? null;
        transforms[slot] = {
          offset: descriptor.offset,
          repeat: descriptor.repeat,
        };
      }
      materials.set(
        surface.id,
        new StandardMaterial({
          ...textures,
          textureTransforms: transforms,
          baseColor: [...surface.diffuse, 1],
          vertexColors: true,
          opacity: surface.opacity,
          transparent: surface.opacity < 1,
          emissive: [r * w, g * w, b * w],
          specularIntensity: lambert ? 0 : 1,
          specularColor: surface.specular,
          roughness: lambert
            ? 1
            : Math.sqrt(2 / (Math.max(0, surface.shininess) + 2)),
        }),
      );
    }
    for (const g of asset.meshes) {
      const geometry = new BufferGeometry(g.renderGeometry ?? g);
      owned.add(geometry);
      if (!geometry.normals) geometry.computeVertexNormals();
      const slots = g.renderGeometry?.materialIndices;
      if (!slots?.length || slots.every((slot) => slot === slots[0])) {
        geometries.set(g.id, [{ slot: slots?.[0] ?? 0, geometry }]);
        continue;
      }
      const expanded = geometry.toNonIndexed();
      owned.add(expanded);
      const ranges = [];
      for (let start = 0; start < slots.length;) {
        let end = start + 1;
        while (end < slots.length && slots[end] === slots[start]) end++;
        const slice = (data: Float32Array | undefined, stride: number) =>
          data?.subarray(start * 3 * stride, end * 3 * stride);
        const part = new BufferGeometry({
          positions: expanded.positions.subarray(start * 9, end * 9),
          normals: slice(expanded.normals, 3),
          uvs: slice(expanded.uvs, 2),
          uvs1: slice(expanded.uvs1, 2),
          colors: slice(expanded.colors, 4),
        });
        owned.add(part);
        ranges.push({ slot: slots[start], geometry: part });
        start = end;
      }
      geometries.set(g.id, ranges);
    }
    const children = new Map<string | undefined, FbxModel[]>();
    for (const m of asset.models) {
      let list = children.get(m.parent);
      if (!list) {
        list = [];
        children.set(m.parent, list);
      }
      list.push(m);
    }
    const identity = new Matrix4();
    const pending = (children.get(undefined) ?? [])
      .map((model) => ({
        model,
        parent: scene,
        local: identity,
        world: identity,
      }))
      .reverse();
    while (pending.length) {
      const { model, parent, local, world } = pending.pop()!;
      const group = new Group();
      group.name = model.name;
      models.set(model.id, group);
      parent.add(group);
      const matrix = localMatrix(model.transform, local, world);
      const determinant = matrix.determinant();
      // FBX follows the signed-X convention when decomposing a reflection.
      if (determinant < 0) matrix.scale(new Vector3(-1, 1, 1));
      matrix.decompose(
        group.transform.position,
        group.transform.rotation,
        group.transform.scale,
      );
      if (determinant < 0) group.transform.scale.x *= -1;
      else if (determinant === 0) group.transform.scale.set(1, 1, 1);
      group.transform.updateLocalMatrix();
      const actual = group.transform.localMatrix,
        global = world.clone().multiply(actual);
      const geo = geometric(model.transform);
      for (const id of model.meshIds) attach(group, id, geo, model.materialIds);
      const nested = children.get(model.id);
      if (nested)
        for (let i = nested.length - 1; i >= 0; i--)
          pending.push({
            model: nested[i],
            parent: group,
            local: actual,
            world: global,
          });
    }
    if (!asset.models.length)
      for (const mesh of asset.meshes) {
        const group = new Group();
        group.name = mesh.name;
        scene.add(group);
        attach(group, mesh.id, identity);
      }
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, models, meshes, materials, dispose };
}
