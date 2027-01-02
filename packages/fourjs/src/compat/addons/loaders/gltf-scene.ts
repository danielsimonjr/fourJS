import type { GltfAsset } from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { StandardMaterial } from "@fourjs/materials";
import { GaussianSplatMesh, Mesh as NativeMesh } from "@fourjs/render";
import {
  Bone as NativeBone,
  MorphWeights,
  DirectionalLight as NativeDirectional,
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
  PointLight as NativePoint,
  SpotLight as NativeSpot,
  type Node,
  type Skeleton as NativeSkeleton,
} from "@fourjs/scene";
import { instantiateEditableGltf } from "../../../gltf.js";
import {
  AnimationClip,
  NumberKeyframeTrack,
  type KeyframeTrack,
  InterpolateDiscrete,
  InterpolateLinear,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "../../animation.js";
import { Color } from "../../basic.js";
import { gltfMorphs } from "../../morph-targets.js";
import {
  Camera,
  OrthographicCamera,
  PerspectiveCamera,
} from "../../cameras.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { DirectionalLight, PointLight, SpotLight } from "../../lights.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { Bone, Skeleton, SkinnedMesh } from "../../skinning.js";
import { Line, LineLoop, LineSegments, Points } from "../../primitives.js";
import {
  LineBasicMaterial,
  PointsMaterial,
} from "../../primitive-materials.js";
import { Matrix4, Vector3 } from "../../math.js";
import { Group, type Object3D } from "../../object3d.js";
import { GaussianSplat } from "../objects/GaussianSplat.js";
import {
  gltfExtras,
  gltfSurface,
  type GltfCompatTexture,
} from "./gltf-surface.js";

/** Editable compatibility objects with shared geometry and material resources. */
export interface GLTF {
  scene: Group;
  scenes: Group[];
  cameras: Camera[];
  animations: AnimationClip[];
  asset: { version: "2.0" };
  userData: Record<string, unknown>;
  /** Dispose the geometry, materials, textures and pose buffers created for this document. */
  dispose(): void;
}

function optics(node: Node): Object3D {
  if (node instanceof NativeBone) return new Bone();
  if (node instanceof NativePerspective)
    return new PerspectiveCamera(
      (node.fieldOfView * 180) / Math.PI,
      node.aspect,
      node.near,
      node.far,
    );
  if (node instanceof NativeOrtho)
    return new OrthographicCamera(
      node.left,
      node.right,
      node.top,
      node.bottom,
      node.near,
      node.far,
    );
  if (node instanceof NativePoint)
    return new PointLight(new Color(...node.color), node.intensity, node.range);
  if (node instanceof NativeDirectional || node instanceof NativeSpot) {
    const color = new Color(...node.color);
    const lamp =
      node instanceof NativeDirectional
        ? new DirectionalLight(color, node.intensity)
        : new SpotLight(
            color,
            node.intensity,
            node.range,
            node.outerConeAngle,
            1 - node.innerConeAngle / node.outerConeAngle,
          );
    // Punctual glTF lights emit along their local -Z direction.
    lamp.target.position.set(0, 0, -1);
    lamp.add(lamp.target);
    return lamp;
  }
  return new Group();
}

function checkFeatures(asset: GltfAsset) {
  if (!asset.scenes.length) throw new Error("No glTF scene to load.");
  if (
    asset.meshes.some((mesh) =>
      mesh.primitives.some(
        (p) =>
          mesh.morphTargetCount && (p.gaussianSplats || p.mode !== "triangles"),
      ),
    )
  )
    throw new Error(
      "Use instantiateGltf for morph targets on non-triangle or Gaussian splat primitives.",
    );
  for (const node of asset.nodes) {
    if (node.skin === null) continue;
    if (asset.skins[node.skin].joints.length > 65536)
      throw new RangeError("A skin may address at most 65,536 joints.");
    if (
      node.mesh === null ||
      asset.meshes[node.mesh].primitives.some(
        (p) => p.mode !== "triangles" || !p.joints || !p.weights,
      )
    )
      throw new Error(
        "GLTFLoader needs triangles with JOINTS_0 and WEIGHTS_0 on each skinned primitive.",
      );
  }
  if (
    asset.animations.some((clip) =>
      clip.channels.some((channel) => channel.interpolation === "hermite"),
    )
  )
    throw new Error("Use instantiateGltf for CUBICSPLINE animation tracks.");
}

function sceneOf(node: Object3D) {
  while (node.parent) node = node.parent;
  return node;
}

type SurfaceMesh = SkinnedMesh<BufferGeometry, MeshSurface>;

/** Convert the validated native graph once, retaining resource identity across scenes. */
export function convertGltf(asset: GltfAsset): GLTF {
  checkFeatures(asset);
  const { instance, records } = instantiateEditableGltf(asset);
  const cameras: Camera[] = [];
  const objects = new Map<Node, Object3D>();
  const geometry = new Map<NativeGeometry, BufferGeometry>();
  const materials = new Map<
    StandardMaterial,
    Map<string, ReturnType<typeof gltfSurface>>
  >();
  const textures = new Set<GltfCompatTexture>();
  const generated = new Set<{ dispose(): void }>();
  const skins = new Map<NativeSkeleton, SurfaceMesh[]>();
  const morphMeshes = new Map<Float32Array, Object3D[]>();
  const splatGeometry = new Set<BufferGeometry>();
  function draw(source: NativeMesh<StandardMaterial>) {
    const buffer = source.bindGeometry;
    const primitive = records.get(buffer)!;
    const authored = primitive.authoredLine;
    const morphs = source.getComponent(MorphWeights);
    let geom = geometry.get(buffer);
    if (!geom) {
      geom = new BufferGeometry(buffer);
      geometry.set(buffer, geom);
      if (morphs) geom.morphAttributes = gltfMorphs(buffer, morphs.targetNames);
      // Reuse the decoded pre-expansion accessor. A sequential strip or
      // loop has no authored index, even though its native draw uses pairs.
      if (authored)
        geom.setIndex(
          authored.indices ? new BufferAttribute(authored.indices, 1) : null,
        );
    }
    const surface = source.material;
    let variants = materials.get(surface);
    if (!variants) {
      variants = new Map<string, ReturnType<typeof gltfSurface>>();
      materials.set(surface, variants);
    }
    // One glTF material can drive both primitive types, with and without
    // vertex tints. Unlit draws with no color attribute must keep their tint.
    const colored = !!buffer.colors && surface.vertexColors;
    const key = buffer.mode + (colored ? "-color" : "");
    let material = variants.get(key);
    if (!material) {
      const record =
        primitive.material === null
          ? undefined
          : asset.materials[primitive.material];
      material = gltfSurface(surface, record, textures, buffer.mode, colored);
      variants.set(key, material);
    }
    if (material instanceof PointsMaterial) {
      const object = new Points(geom, material);
      generated.add(object);
      return object;
    }
    if (material instanceof LineBasicMaterial) {
      const Type =
        authored?.mode === 2
          ? LineLoop
          : authored?.mode === 3
            ? Line
            : LineSegments;
      const object = new Type(geom, material);
      generated.add(object);
      return object;
    }
    const mesh = source.skeleton
      ? new SkinnedMesh(geom, material)
      : new Mesh(geom, material);
    if (morphs || source.skeleton) generated.add(mesh);
    if (morphs) {
      mesh.morphTargetInfluences = morphs.weights;
      let parts = morphMeshes.get(morphs.weights);
      if (!parts) morphMeshes.set(morphs.weights, (parts = []));
      parts.push(mesh);
    }
    if (source.skeleton && mesh instanceof SkinnedMesh) {
      mesh.frustumCulled = source.frustumCulled;
      let meshes = skins.get(source.skeleton);
      if (!meshes) skins.set(source.skeleton, (meshes = []));
      meshes.push(mesh);
    }
    return mesh;
  }
  function convert(node: Node): Object3D {
    let object: Object3D;
    if (node instanceof GaussianSplatMesh) {
      const cloud = new GaussianSplat(node);
      splatGeometry.add(cloud.geometry);
      object = cloud;
    } else {
      object =
        node instanceof NativeMesh
          ? draw(node as NativeMesh<StandardMaterial>)
          : optics(node);
    }
    objects.set(node, object);
    if (object instanceof Camera) cameras.push(object);
    object.name = node.name;
    const { gltfExtras: extras, ...metadata } = node.metadata;
    object.userData = { ...gltfExtras(extras), ...metadata };
    object.position.copy(node.position);
    object.scale.copy(node.scale);
    object.quaternion.copy(node.rotation);
    const { pivot } = node.transform;
    if (pivot.x || pivot.y || pivot.z) object.pivot = new Vector3().copy(pivot);
    for (const child of [...node.children]) object.add(convert(child));
    return object;
  }
  const dispose = () => {
    for (const draw of generated) draw.dispose();
    generated.clear();
    for (const resource of geometry.values()) resource.dispose();
    for (const variants of materials.values())
      for (const resource of variants.values()) resource.dispose();
    for (const texture of textures) texture.dispose();
    for (const resource of splatGeometry) resource.dispose();
    geometry.clear();
    materials.clear();
    textures.clear();
    splatGeometry.clear();
    instance.dispose();
  };
  try {
    const scenes = instance.scenes.map((group) => convert(group) as Group);
    // Joints often follow the mesh or live in a separate root of its scene.
    // Native skeleton identity already distinguishes repeated scene roots.
    for (const [rig, meshes] of skins) {
      const owner = sceneOf(meshes[0]);
      if (meshes.some((mesh) => sceneOf(mesh) !== owner))
        throw new Error("A skin cannot bind joints across different scenes.");
      const bones = rig.bones.map((bone) => {
        const joint = objects.get(bone);
        if (!(joint instanceof Bone) || sceneOf(joint) !== owner)
          throw new Error("A skin joint lies outside its mesh's scene.");
        return joint;
      });
      const skeleton = new Skeleton(
        bones,
        bones.map((_, i) =>
          new Matrix4().fromArray(rig.inverseBindMatrices, 16 * i),
        ),
      );
      generated.add(skeleton);
      // glTF inverse binds already include the mesh bind frame. Supplying
      // identity avoids recapturing rest transforms from an animated pose.
      const frame = new Matrix4();
      for (const mesh of meshes) mesh.bind(skeleton, frame);
    }
    const scene = scenes[asset.defaultScene ?? 0];
    let morphValues = 0;
    const animations = asset.animations.map((clip, index) => {
      const tracks = clip.channels.flatMap<KeyframeTrack>(
        ({ node, path, interpolation, times, values }) => {
          if (path === "weights") {
            const weights = instance.morphWeights[node];
            const parts = weights && morphMeshes.get(weights);
            if (!parts?.length)
              throw new TypeError("Missing morph animation target.");
            morphValues += values.length * parts.length;
            if (morphValues > 4194304)
              throw new RangeError(
                "Expanded morph clips exceed 4,194,304 values.",
              );
            return parts.map(
              (mesh) =>
                new NumberKeyframeTrack(
                  mesh.uuid + ".morphTargetInfluences",
                  times,
                  values,
                  interpolation === "step"
                    ? InterpolateDiscrete
                    : InterpolateLinear,
                ),
            );
          }
          const object = objects.get(instance.nodes[node]);
          if (!object)
            throw new Error(
              "An animation target lies outside the loaded scenes.",
            );
          const key =
            path === "translation"
              ? "position"
              : path === "rotation"
                ? "quaternion"
                : path;
          const Track =
            path === "rotation" ? QuaternionKeyframeTrack : VectorKeyframeTrack;
          return new Track(
            object.uuid + "." + key,
            times,
            values,
            interpolation === "step" ? InterpolateDiscrete : InterpolateLinear,
          );
        },
      );
      return new AnimationClip(instance.animations[index].name, -1, tracks);
    });
    scene.animations = animations.slice();
    for (const group of scenes) group.updateMatrixWorld(true);
    return {
      scene,
      scenes,
      cameras,
      animations,
      asset: { version: "2.0" },
      userData: gltfExtras(asset.extras),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
