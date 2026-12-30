import type { GltfAsset } from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { StandardMaterial } from "@fourjs/materials";
import { Mesh as NativeMesh } from "@fourjs/render";
import {
  DirectionalLight as NativeDirectional,
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
  PointLight as NativePoint,
  SpotLight as NativeSpot,
  type Node,
} from "@fourjs/scene";
import { gltfGeometryRecords, instantiateGltf } from "../../../gltf.js";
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
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { DirectionalLight, PointLight, SpotLight } from "../../lights.js";
import { Mesh } from "../../mesh.js";
import { Line, LineLoop, LineSegments, Points } from "../../primitives.js";
import {
  LineBasicMaterial,
  PointsMaterial,
} from "../../primitive-materials.js";
import { Vector3 } from "../../math.js";
import { Group, type Object3D } from "../../object3d.js";
import type { DataTexture } from "../../texture.js";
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
        mesh.morphTargetCount || mesh.primitives.some((p) => p.gaussianSplats),
    )
  )
    throw new Error(
      "Use instantiateGltf for skins, morph targets or Gaussian splats.",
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
  const instance = instantiateGltf(asset);
  const cameras: Camera[] = [];
  const objects = new Map<Node, Object3D>();
  const geometry = new Map<NativeGeometry, BufferGeometry>();
  const records = gltfGeometryRecords(asset);
  const materials = new Map<
    StandardMaterial,
    Map<string, ReturnType<typeof gltfSurface>>
  >();
  const textures = new Set<DataTexture>();
  const generated = new Set<Line | Points>();
  function draw(source: NativeMesh<StandardMaterial>) {
    const buffer = source.bindGeometry;
    const primitive = records.get(buffer)!;
    const authored = primitive.authoredLine;
    let geom = geometry.get(buffer);
    if (!geom) {
      geom = new BufferGeometry(buffer);
      geometry.set(buffer, geom);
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
    return new Mesh(geom, material);
  }
  function convert(node: Node): Object3D {
    const object =
      node instanceof NativeMesh
        ? draw(node as NativeMesh<StandardMaterial>)
        : optics(node);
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
    for (const child of node.children) object.add(convert(child));
    return object;
  }
  const dispose = () => {
    for (const draw of generated) draw.dispose();
    generated.clear();
    for (const resource of geometry.values()) resource.dispose();
    for (const variants of materials.values())
      for (const resource of variants.values()) resource.dispose();
    for (const texture of textures) texture.dispose();
    geometry.clear();
    materials.clear();
    textures.clear();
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
  } finally {
    // The compatibility materials own independent output textures and state.
    for (const surface of new Set([...instance.materials, ...materials.keys()]))
      surface.dispose();
  }
}
