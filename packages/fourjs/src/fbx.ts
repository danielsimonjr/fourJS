import { bindFbxAnimations, type FbxAnimationTarget } from "./fbx-animation.js";
import type { AnimationClip } from "@fourjs/animation";
import { requireHierarchyDepth } from "./hierarchy-limit.js";
import { fbxCpuMorph } from "./fbx-cpu-morph.js";
import {
  setFbxMorphWeights,
  type FbxAsset,
  type FbxModel,
  type FbxSkin,
  type FbxTexture,
  type FbxTextureSlot,
  type FbxTransform,
  type FbxMorphChannel,
} from "@fourjs/assets";
import { BufferGeometry, MAX_MORPH_TARGETS } from "@fourjs/geometry";
import {
  StandardMaterial,
  type StandardMaterialOptions,
  type MaterialTexture,
} from "@fourjs/materials";
import { srgbToLinear, Matrix4, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  Bone,
  Skeleton,
  resolveWorldTransform,
  Group,
  MorphWeights,
} from "@fourjs/scene";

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
  readonly clips: readonly AnimationClip[];
  readonly animationTarget: FbxAnimationTarget;
  readonly scene: Group;
  readonly models: ReadonlyMap<string, Group>;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  readonly materials: ReadonlyMap<string, StandardMaterial>;
  /** Sets a model’s blend channel strength in FBX percentage units. */
  setMorphPercent(modelId: string, channelId: string, percent: number): void;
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
      {
        slot: number;
        geometry: BufferGeometry;
        source?: Uint16Array | Uint32Array;
      }[]
    >(),
    owned = new Set<BufferGeometry>(),
    meshes: Mesh<StandardMaterial>[] = [];
  const cpuUpdates = new Map<string, (() => void)[]>();
  const bindingsByModel = new Map<
    string,
    Map<
      string,
      { weights: Float32Array; offset: number; channel: FbxMorphChannel }[]
    >
  >();
  function setMorphPercent(
    modelId: string,
    channelId: string,
    percent: number,
  ) {
    const bindings = bindingsByModel.get(modelId)?.get(channelId);
    if (!bindings) throw new RangeError("Unknown FBX model morph channel.");
    for (const b of bindings)
      setFbxMorphWeights(b.weights, b.offset, b.channel, percent);
    for (const update of cpuUpdates.get(modelId) ?? []) update();
  }
  const skinDraws = new Map<Mesh<StandardMaterial>, FbxSkin>();
  const joints = new Set<string>();
  for (const skin of asset.skins?.values() ?? [])
    for (const id of skin.bones) joints.add(id);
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
    modelId = id,
  ) {
    const channels = asset.morphChannels?.get(id) ?? [];
    const count = channels.reduce((n, c) => n + c.targets.length, 0);
    const weights = new Float32Array(count);
    if (count) {
      let byChannel = bindingsByModel.get(modelId);
      if (!byChannel) {
        byChannel = new Map();
        bindingsByModel.set(modelId, byChannel);
      }
      let offset = 0;
      for (const channel of channels) {
        let list = byChannel.get(channel.id);
        if (!list) {
          list = [];
          byChannel.set(channel.id, list);
        }
        list.push({ weights, offset, channel });
        setFbxMorphWeights(weights, offset, channel, channel.percent);
        offset += channel.targets.length;
      }
    }
    for (const { slot, geometry, source } of geometries.get(id)!) {
      let draw = geometry;
      if (count > MAX_MORPH_TARGETS) {
        const result = fbxCpuMorph(
          geometry,
          source,
          channels.flatMap((c) => c.targets),
          weights,
        );
        draw = result.geometry;
        owned.add(draw);
        let updates = cpuUpdates.get(modelId);
        if (!updates) {
          updates = [];
          cpuUpdates.set(modelId, updates);
        }
        updates.push(result.update);
      }
      const mesh = new Mesh(
        draw,
        materials.get(bindings[Math.max(0, slot)]) ?? material,
      );
      if (count && count <= MAX_MORPH_TARGETS)
        mesh.addComponent(new MorphWeights(weights));
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(matrix);
      mesh.name = parent.name;
      parent.add(mesh);
      meshes.push(mesh);
      const skin = asset.skins?.get(id);
      if (skin) skinDraws.set(mesh, skin);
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
      const targets =
        asset.morphChannels?.get(g.id)?.flatMap((channel) => channel.targets) ??
        [];
      const gpu = targets.length <= MAX_MORPH_TARGETS ? targets : [];
      const skin = asset.skins?.get(g.id),
        control = g.renderGeometry?.controlPoints;
      let indices = skin?.joints,
        weights = skin?.weights;
      if (skin && control) {
        indices = new Uint16Array(control.length * 4);
        weights = new Float32Array(control.length * 4);
        for (let v = 0; v < control.length; v++) {
          const p = control[v] * 4;
          indices.set(skin.joints.subarray(p, p + 4), v * 4);
          weights.set(skin.weights.subarray(p, p + 4), v * 4);
        }
      }
      const geometry = new BufferGeometry({
        ...(g.renderGeometry ?? g),
        joints: indices,
        weights,
        positions1: gpu[0]?.positions,
        normals1: gpu[0]?.normals,
        extraMorphTargets: gpu.slice(1),
      });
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
        const rangeIndices = geometry.indices!.subarray(start * 3, end * 3);
        const part = new BufferGeometry({
          positions: expanded.positions.subarray(start * 9, end * 9),
          normals: slice(expanded.normals, 3),
          uvs: slice(expanded.uvs, 2),
          uvs1: slice(expanded.uvs1, 2),
          colors: slice(expanded.colors, 4),
          joints: expanded.joints?.subarray(start * 12, end * 12),
          weights: slice(expanded.weights, 4),
          positions1: slice(expanded.positions1, 3),
          normals1: slice(expanded.normals1, 3),
          extraMorphTargets: expanded.extraMorphTargets?.map((t) => ({
            positions: t.positions.subarray(start * 9, end * 9),
            normals: slice(t.normals, 3),
          })),
        });
        owned.add(part);
        ranges.push({
          slot: slots[start],
          geometry: part,
          source: rangeIndices,
        });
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
        depth: 1,
      }))
      .reverse();
    while (pending.length) {
      const { model, parent, local, world, depth } = pending.pop()!;
      requireHierarchyDepth(depth, "FBX model");
      const isJoint = joints.has(model.id);
      const group =
        isJoint || model.kind === "LimbNode" || model.kind === "Root"
          ? new Bone()
          : new Group();
      group.name = model.name;
      models.set(model.id, group);
      parent.add(group);
      const pose =
        group instanceof Bone && !isJoint
          ? asset.bindPoses?.get(model.id)
          : undefined;
      const matrix = pose
        ? world.clone().invert().multiply(new Matrix4().fromArray(pose))
        : localMatrix(model.transform, local, world);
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
      for (const id of model.meshIds)
        attach(group, id, geo, model.materialIds, model.id);
      const nested = children.get(model.id);
      if (nested)
        for (let i = nested.length - 1; i >= 0; i--)
          pending.push({
            model: nested[i],
            parent: group,
            local: actual,
            world: global,
            depth: depth + 1,
          });
    }
    if (!asset.models.length)
      for (const mesh of asset.meshes) {
        const group = new Group();
        group.name = mesh.name;
        scene.add(group);
        attach(group, mesh.id, identity);
      }
    for (const [mesh, skin] of skinDraws) {
      const bind = resolveWorldTransform(mesh);
      const inverses = new Float32Array(16 * skin.bones.length);
      const bones = skin.bones.map((id, i) => {
        const bone = models.get(id);
        if (!(bone instanceof Bone))
          throw new RangeError("Missing FBX skeleton bone.");
        const m = new Matrix4().fromArray(skin.transformLinks[i]);
        if (m.determinant() === 0)
          throw new RangeError("Singular FBX cluster TransformLink.");
        inverses.set(m.invert().multiply(bind).elements, 16 * i);
        return bone;
      });
      mesh.skinningMode = "cpu";
      mesh.skeleton = new Skeleton(bones, inverses);
    }
    return {
      scene,
      models,
      meshes,
      materials,
      setMorphPercent,
      dispose,
      ...bindFbxAnimations(asset, models, setMorphPercent),
    };
  } catch (e) {
    dispose();
    throw e;
  }
}
