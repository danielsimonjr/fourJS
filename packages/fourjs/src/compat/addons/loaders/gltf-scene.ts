import type { GltfAsset } from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { StandardMaterial } from "@fourjs/materials";
import { GaussianSplatMesh, Mesh as NativeMesh } from "@fourjs/render";
import {
  DirectionalLight as NativeDirectional,
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
  PointLight as NativePoint,
  SpotLight as NativeSpot,
  type Node,
} from "@fourjs/scene";
import { instantiateEditableGltf } from "../../../gltf.js";
import {
  AnimationClip,
  InterpolateDiscrete,
  InterpolateLinear,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "../../animation.js";
import { Color } from "../../basic.js";
import {
  Camera,
  OrthographicCamera,
  PerspectiveCamera,
} from "../../cameras.js";
import { BufferGeometry } from "../../geometry.js";
import { DirectionalLight, PointLight, SpotLight } from "../../lights.js";
import { Mesh } from "../../mesh.js";
import { Vector3 } from "../../math.js";
import { Group, type Object3D } from "../../object3d.js";
import type { DataTexture } from "../../texture.js";
import { GaussianSplat } from "../objects/GaussianSplat.js";
import { gltfExtras, gltfSurface } from "./gltf-surface.js";

/** Editable compatibility objects with shared geometry and material resources. */
export interface GLTF {
  scene: Group;
  scenes: Group[];
  cameras: Camera[];
  animations: AnimationClip[];
  asset: { version: "2.0" };
  userData: Record<string, unknown>;
  /** Dispose the geometry, materials and textures created for this document. */
  dispose(): void;
}

function optics(node: Node): Object3D {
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
    asset.skins.length ||
    asset.meshes.some(
      (mesh) =>
        mesh.morphTargetCount ||
        mesh.primitives.some(
          (p) => p.mode !== "triangles" && !p.gaussianSplats,
        ),
    )
  )
    throw new Error(
      "Use instantiateGltf for skins, morph targets or non-triangle primitives.",
    );
  if (
    asset.animations.some((clip) =>
      clip.channels.some((channel) => channel.interpolation === "hermite"),
    )
  )
    throw new Error("Use instantiateGltf for CUBICSPLINE animation tracks.");
}

/** Convert the validated native graph once, retaining resource identity across scenes. */
export function convertGltf(asset: GltfAsset): GLTF {
  checkFeatures(asset);
  const instance = instantiateEditableGltf(asset);
  const cameras: Camera[] = [];
  const objects = new Map<Node, Object3D>();
  const geometry = new Map<NativeGeometry, BufferGeometry>();
  const materials = new Map<StandardMaterial, ReturnType<typeof gltfSurface>>();
  const records = new Map(
    instance.materials.map((material, i) => [material, asset.materials[i]]),
  );
  const textures = new Set<DataTexture>();
  const splatGeometry = new Set<BufferGeometry>();
  function draw(source: NativeMesh<StandardMaterial>) {
    const buffer = source.bindGeometry;
    let geom = geometry.get(buffer);
    if (!geom) geometry.set(buffer, (geom = new BufferGeometry(buffer)));
    const surface = source.material;
    let material = materials.get(surface);
    if (!material)
      materials.set(
        surface,
        (material = gltfSurface(surface, records.get(surface), textures)),
      );
    return new Mesh(geom, material);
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
    for (const resource of geometry.values()) resource.dispose();
    for (const resource of materials.values()) resource.dispose();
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
    const scene = scenes[asset.defaultScene ?? 0];
    const animations = asset.animations.map((clip, index) => {
      const tracks = clip.channels.map(
        ({ node, path, interpolation, times, values }) => {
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
