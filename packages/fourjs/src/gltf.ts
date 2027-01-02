/**
 * §78 glTF assembly — `instantiateGltf` (A-19's closing packet, 2026-08-29).
 *
 * `@fourjs/assets` parses a glTF file into plain validated data (its `gltf.ts`
 * states the tier and every refusal), because the frozen §3.1 matrix gives
 * that package `core` alone: a `Mesh`, a `Skeleton`, a `StandardMaterial`,
 * a `BufferGeometry`, and an `AnimationClip` are five packages it may not
 * name. The umbrella is the one place that sees all of them at once — the
 * same argument that put `scene-serializers.ts`, `Text`, and
 * `createPickProvider` here — so assembly lives in this module and adds no
 * dependency edge anywhere.
 *
 * ```ts
 * const asset = await assets.load("/models/robot.glb", gltfLoader);
 * const robot = instantiateGltf(asset);
 * app.scene.add(robot.scene!);
 * new AnimationMixer(robot).play(robot.animations[0]);
 * ```
 *
 * ## Sharing, per §78's own sentence
 *
 * §78: *"loaded assets should be instantiated without sharing mutable
 * transforms while safely sharing immutable geometry and textures."* Applied
 * literally:
 *
 * - **Nodes are fresh per call** — every instantiation owns its transforms.
 * - **Geometry and textures are built once per asset** and shared by every
 *   instantiation (a per-asset `WeakMap` cache; the arrays inside are the
 *   parse tier's own, held by reference and never written).
 * - **Materials are fresh per call**, because a material is *mutable* engine
 *   state — §78's sentence names geometry and textures, and tinting one
 *   instance must not tint the others.
 * - **Clips are built once per asset**: a clip is immutable data whose track
 *   paths are node *indices* (`nodes.<i>.transform.<channel>` — RFC 0003's
 *   indexed-array binding form), so one clip plays onto any instantiation by
 *   handing the mixer that instantiation as its target.
 *
 * ## Node shapes
 *
 * A glTF node becomes exactly one scene node, so animation channel `i` always
 * targets `nodes[i]`:
 *
 * - a **skin joint** becomes a `Bone` (its mesh, if any, hangs under it as
 *   identity-transform `Mesh` children — a bone cannot carry geometry);
 * - a node with a **single-primitive mesh** becomes that `Mesh` itself;
 * - a node with a **multi-primitive mesh** becomes a `Group` with one `Mesh`
 *   child per primitive;
 * - a camera-only node becomes its camera. A camera sharing a mesh or a joint
 *   is attached as an identity-transform child of that host;
 * - every other node becomes a `Group`.
 *
 * A matrix-form node is decomposed here (`Matrix4.decompose`), where
 * `@fourjs/math` is visible; the parse tier already refused non-finite
 * elements, and a zero-scale column decomposes to the documented identity
 * rotation rather than `NaN`.
 *
 * ## One-target morphs (RFC 0003 WP-SK.4)
 *
 * A primitive that carries `targets[0]` becomes a `BufferGeometry` with
 * `positions1`/`normals1`. Instantiation attaches a `MorphWeights`
 * component (one weight) on every mesh that has those streams, using
 * `nodes[i].weights` when authored else `meshes[i].weights`, else `[0]`.
 * WebGL mixes the streams; WebGPU skips the draw rather than showing the
 * bind pose. A `weights` animation channel (N floats per key, N = the node's
 * target count) becomes N scalar tracks at `morphWeights.<node>.<k>` over
 * {@link GltfInstance.morphWeights} — one `Float32Array` per node, shared by
 * every `Mesh` of a multi-primitive node, so the track writes the very array
 * the render list reads. The render list keeps that array by **live
 * reference** (it is not copied) and the weights are **not interpolated** at
 * `interpolationAlpha`: a consumer sees whatever the array holds when the list
 * is read.
 *
 * ## Skinned standard materials
 *
 * Each instance owns its skeletons and shares immutable bind geometry. Weighted
 * primitives deform into per-mesh CPU geometry before standard shading, picking
 * and shadows. This supports the asset's full joint palette and animated morphs.
 *
 * ## What a §42 authority is not claimed
 *
 * Playing a loaded clip writes node transforms through the mixer with the
 * instantiation object (not a `Node`) as its target, so no single authority
 * node gates the writes — exactly the landed posture of RFC 0003's skeletal
 * tracks. An application that runs loaded animation beside physics assigns
 * `transformAuthority` on the nodes it hands to each system (§42).
 */

import type {
  GltfAsset,
  GltfCameraRecord,
  GltfChannelRecord,
  GltfMaterialRecord,
  GltfPrimitiveRecord,
} from "@fourjs/assets";
import {
  AnimationClip,
  AnimationTrack,
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
  type ValueAdapter,
} from "@fourjs/animation";
import {
  disposeAll,
  FourError,
  type Disposable,
  type JsonValue,
} from "@fourjs/core";
import { requireHierarchyDepth } from "./hierarchy-limit.js";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  type StandardMaterialOptions,
  type StandardTextureSlot,
  type TextureUvTransform,
} from "@fourjs/materials";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { GaussianSplatMesh, Mesh, Texture } from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  Skeleton,
  PerspectiveCamera,
  OrthographicCamera,
  type Camera,
  DirectionalLight,
  PointLight,
  SpotLight,
  type Node,
} from "@fourjs/scene";

/** Copies a validated asset's immutable extras into independently editable node metadata. */
function editableExtras(value: JsonValue): unknown {
  if (Array.isArray(value)) return value.map(editableExtras);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, editableExtras(child)]),
    );
  return value;
}

/** Converts top-left glTF UV transforms into the loader's bottom-left geometry coordinates. */
function materialTextureTransforms(
  record: GltfMaterialRecord,
): Partial<Record<StandardTextureSlot, TextureUvTransform>> | undefined {
  if (record.textureTransforms === undefined && !record.secondaryUvSlots)
    return undefined;
  const transforms: Partial<Record<StandardTextureSlot, TextureUvTransform>> =
    {};
  const slots = {
    baseColorTexture: "map",
    metallicRoughnessTexture: "metalRoughnessMap",
    emissiveTexture: "emissiveMap",
    normalTexture: "normalMap",
    occlusionTexture: "occlusionMap",
    specularTexture: "specularIntensityMap",
    diffuseRoughnessTexture: "diffuseRoughnessMap",
    diffuseTransmissionTexture: "diffuseTransmissionMap",
    diffuseTransmissionColorTexture: "diffuseTransmissionColorMap",
    anisotropyTexture: "anisotropyMap",
    iridescenceTexture: "iridescenceMap",
    iridescenceThicknessTexture: "iridescenceThicknessMap",
    sheenColorTexture: "sheenColorMap",
    sheenRoughnessTexture: "sheenRoughnessMap",
    thicknessTexture: "thicknessMap",
    transmissionTexture: "transmissionMap",
    clearcoatTexture: "clearcoatMap",
    clearcoatRoughnessTexture: "clearcoatRoughnessMap",
    clearcoatNormalTexture: "clearcoatNormalMap",
    specularColorTexture: "specularColorMap",
  } as const;
  for (const key of Object.keys(slots) as (keyof typeof slots)[]) {
    const source = record.textureTransforms?.[key];
    const secondary = record.secondaryUvSlots?.includes(key);
    if (record[key] === null) continue;
    if (!source) {
      if (secondary) transforms[slots[key]] = { texCoord: 1 };
      continue;
    }
    const { offset, scale, rotation } = source;
    // F(T(F(uv))), where F(u,v) = (u,1-v). The two reflections reverse the
    // rotation and move the translation when V is scaled or rotated.
    transforms[slots[key]] = {
      ...(secondary ? { texCoord: 1 as const } : {}),
      repeat: scale,
      rotation: -rotation,
      offset: [
        offset[0] - Math.sin(rotation) * scale[1],
        1 - offset[1] - Math.cos(rotation) * scale[1],
      ],
    };
  }
  return transforms;
}

/**
 * One instantiation of a parsed glTF asset: fresh nodes over shared geometry,
 * textures, and clips. See the module header for exactly what is shared.
 */
export interface GltfInstance extends Disposable {
  /**
   * Release this instance's original meshes and materials, including generated
   * variants. Shared geometry and textures live until the last instance is
   * released. Safe to repeat. Detach the scenes before disposal. The caller
   * retains ownership of the parsed asset and any replacement resources.
   */
  dispose(): void;
  /** Material variants available across this document. */
  readonly materialVariants: readonly string[];
  /** Switch mapped primitives together. Pass null to restore the authored defaults. */
  selectMaterialVariant(name: string | null): void;
  /**
   * The file's default scene as a `Group`, or `null` when the file declares
   * none — glTF says a viewer may then display nothing, and inventing a
   * default would hide an authoring decision.
   */
  readonly scene: Group | null;
  /** Instantiated cameras in referencing node order. Shared definitions produce independent cameras. */
  readonly cameras: readonly Camera[];
  /** Every scene, in file order, each a `Group` over its root nodes. */
  readonly scenes: readonly Group[];
  /** File-wide animation target with shared nodes and morph weights rebound to their copies in this scene. */
  getSceneAnimationTarget(
    sceneIndex: number,
  ): Pick<GltfInstance, "nodes" | "morphWeights">;
  /**
   * The instantiated nodes, index-aligned with the file's `nodes` array —
   * the array every loaded clip's track paths index, and therefore the
   * object to hand an `AnimationMixer` as its target.
   */
  readonly nodes: readonly Node[];
  /** This instantiation's materials, index-aligned with the file's. */
  readonly materials: readonly StandardMaterial[];
  /**
   * The asset's clips, in file order — shared across instantiations (see the
   * module header), playable onto this instance:
   * `new AnimationMixer(instance).play(instance.animations[0])`.
   */
  readonly animations: readonly AnimationClip[];
  /**
   * Per node (index-aligned with {@link GltfInstance.nodes}), the morph
   * weight array every `MorphWeights` component of that node holds, or
   * `null` for a node without morph targets. Loaded `weights` tracks bind
   * `morphWeights.<node>.<k>` (RFC 0003's indexed-element form).
   */
  readonly morphWeights: readonly (Float32Array | null)[];
  /** Per-node names from mesh extras.targetNames, indexing that node's live morph weights.
   * Missing or malformed names fall back to decimal indices. */
  readonly morphTargetIndices: readonly (ReadonlyMap<string, number> | null)[];
}

/** What one asset shares across every instantiation. */
interface SharedResources {
  references: number;
  /** One geometry per primitive, indexed `[mesh][primitive]`. */
  readonly geometries: readonly (readonly BufferGeometry[])[];
  /** One renderer texture per decoded texture, sparse like the asset's. */
  readonly textures: readonly (Texture | null)[];
  /** One clip per animation. */
  readonly clips: readonly AnimationClip[];
}

/** The per-asset share, keyed weakly so a dropped asset takes it along. */
const sharedResources = /* @__PURE__ */ new WeakMap<
  GltfAsset,
  SharedResources
>();

/**
 * The morph-target count of node `index`: authored `nodes[i].weights`, else
 * `meshes[i].weights`, else the geometry's target streams, else `null`.
 */
function morphCountOf(asset: GltfAsset, index: number): number | null {
  const record = asset.nodes[index];
  if (record.morphWeights !== undefined) {
    return record.morphWeights.length;
  }
  if (record.mesh === null) {
    return null;
  }
  const mesh = asset.meshes[record.mesh];
  if (mesh.morphWeights !== undefined) {
    return mesh.morphWeights.length;
  }
  if (mesh.morphTargetCount !== undefined) return mesh.morphTargetCount;
  for (const primitive of mesh.primitives) {
    if (primitive.positions1 || primitive.normals1 || primitive.tangents1) {
      return 1 + (primitive.extraMorphTargets?.length ?? 0);
    }
  }
  return null;
}

/** Unpacks glTF key groups into native values and per-second Hermite tangents. */
function channelTrack<T>(
  channel: GltfChannelRecord,
  path: string,
  adapter: ValueAdapter<T>,
  width: number,
  read: (offset: number) => T,
): AnimationTrack<T> {
  const times = Array.from(channel.times);
  const cubic = channel.interpolation === "hermite";
  const stride = width * (cubic ? 3 : 1);
  const keys = (group: number): T[] =>
    times.map((_, i) => read(i * stride + group * width));
  return new AnimationTrack({
    path,
    adapter,
    times,
    interpolation: channel.interpolation,
    values: keys(cubic ? 1 : 0),
    ...(cubic ? { inTangents: keys(0), outTangents: keys(2) } : {}),
  });
}

/** Scratch for matrix-form node decomposition (§7b: no per-call allocation). */
const matrixScratch = /* @__PURE__ */ new Matrix4();

function releaseBuffers(resources: SharedResources) {
  for (const list of resources.geometries)
    for (const geometry of list) geometry.dispose();
  for (const texture of resources.textures) texture?.dispose();
}

/** Retain one reference. Record allocations before processing fallible attributes or clips. */
function resourcesFor(
  asset: GltfAsset,
  cache: typeof sharedResources,
): SharedResources {
  const existing = cache.get(asset);
  if (existing) {
    existing.references++;
    return existing;
  }
  const geometries: BufferGeometry[][] = [];
  const textures: (Texture | null)[] = [];
  const clips: AnimationClip[] = [];
  const resources = { geometries, textures, clips, references: 1 };
  try {
    buildResources(asset, geometries, textures, clips);
    cache.set(asset, resources);
    return resources;
  } catch (error) {
    releaseBuffers(resources);
    throw error;
  }
}

function buildResources(
  asset: GltfAsset,
  geometries: BufferGeometry[][],
  textures: (Texture | null)[],
  clips: AnimationClip[],
) {
  for (const mesh of asset.meshes) {
    const list: BufferGeometry[] = [];
    geometries.push(list);
    for (const primitive of mesh.primitives) {
      // The parse tier validated everything this constructor validates
      // (alignment, finiteness, index ranges), so construction cannot refuse
      // a parsed primitive; the arrays are handed over by reference.
      const geometry = new BufferGeometry({
        positions: primitive.positions,
        normals: primitive.normals,
        uvs: primitive.uvs,
        uvs1: primitive.uvs1,
        tangents: primitive.tangents,
        colors: primitive.colors,
        joints: primitive.joints,
        weights: primitive.weights,
        positions1: primitive.positions1,
        normals1: primitive.normals1,
        tangents1: primitive.tangents1,
        extraMorphTargets: primitive.extraMorphTargets,
        indices: primitive.indices,
        mode: primitive.mode,
      });
      list.push(geometry);
      if (primitive.customAttributes) {
        const reserved = new Set(
          primitive.customAttributes.map((a) => a.semantic.slice(1)),
        );
        let serial = 0;
        for (const a of primitive.customAttributes) {
          let name = a.semantic.slice(1);
          if (!BufferAttribute.acceptsName(name)) {
            do {
              name = "gltfAttribute" + String(serial++);
            } while (reserved.has(name));
          }
          const attribute = new BufferAttribute(
            a.array,
            a.itemSize,
            a.normalized,
          );
          attribute.semantic = a.semantic;
          geometry.setAttribute(name, attribute);
        }
      }
    }
  }

  for (const decoded of asset.textures)
    textures.push(decoded === null ? null : new Texture(decoded));

  for (let i = 0; i < asset.animations.length; i += 1) {
    const animation = asset.animations[i];
    const tracks: AnimationTrackLike[] = [];
    for (const channel of animation.channels) {
      const data = channel.values;
      if (channel.path === "weights") {
        const count = morphCountOf(asset, channel.node);
        const groups =
          channel.times.length * (channel.interpolation === "hermite" ? 3 : 1);
        const perKey = groups === 0 ? 0 : data.length / groups;
        if (count === null || perKey !== count) {
          throw new FourError(
            "ASSET_LOAD_FAILED",
            `Cannot instantiate glTF "${asset.url}": animations[${String(i)}] weights channel on node ${String(channel.node)} carries ${String(perKey)} values per key; the node has ${count === null ? "no" : String(count)} morph targets.`,
            { context: { url: asset.url, node: channel.node, perKey, count } },
          );
        }
        for (let k = 0; k < count; k += 1) {
          tracks.push(
            channelTrack(
              channel,
              `morphWeights.${String(channel.node)}.${String(k)}`,
              numberAdapter,
              count,
              (offset) => data[offset + k],
            ),
          );
        }
      } else if (channel.path === "rotation") {
        tracks.push(
          channelTrack(
            channel,
            `nodes.${String(channel.node)}.transform.rotation`,
            quaternionAdapter,
            4,
            (offset) =>
              new Quaternion(
                data[offset],
                data[offset + 1],
                data[offset + 2],
                data[offset + 3],
              ),
          ),
        );
      } else {
        const field = channel.path === "translation" ? "position" : "scale";
        tracks.push(
          channelTrack(
            channel,
            `nodes.${String(channel.node)}.transform.${field}`,
            vector3Adapter,
            3,
            (offset) =>
              new Vector3(data[offset], data[offset + 1], data[offset + 2]),
          ),
        );
      }
    }
    clips.push(
      new AnimationClip({
        // A clip needs a non-empty name; an unnamed animation gets its index,
        // which is deterministic per input bytes (§33).
        name: animation.name === "" ? `animation.${String(i)}` : animation.name,
        tracks,
      }),
    );
  }
}

/** Refuses a node chain the scene graph cannot traverse, before any node is built. */
function requireBoundedDepth(asset: GltfAsset): void {
  const count = asset.nodes.length;
  // The parse tier guarantees one parent per node and no cycles.
  const child = new Uint8Array(count);
  for (const record of asset.nodes)
    for (const index of record.children) child[index] = 1;
  const depth = new Uint32Array(count);
  const pending: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (child[i] === 0) {
      depth[i] = 1;
      pending.push(i);
    }
  }
  while (pending.length > 0) {
    const i = pending.pop()!;
    requireHierarchyDepth(depth[i], "glTF node", asset.url);
    for (const index of asset.nodes[i].children) {
      depth[index] = depth[i] + 1;
      pending.push(index);
    }
  }
}

/** Creates a fresh camera for a node referencing a glTF projection definition. */
function instantiateCamera(record: GltfCameraRecord): Camera {
  const camera =
    record.type === "perspective"
      ? new PerspectiveCamera({
          fieldOfView: record.yfov,
          aspect: record.aspectRatio ?? 1,
          autoAspect: record.aspectRatio === undefined,
          near: record.znear,
          far: record.zfar ?? Infinity,
        })
      : new OrthographicCamera({
          left: -record.xmag,
          right: record.xmag,
          bottom: -record.ymag,
          top: record.ymag,
          near: record.znear,
          far: record.zfar,
        });
  camera.name = record.name;
  camera.ignoreViewScale = true;
  return camera;
}

/**
 * Instantiates a parsed {@link GltfAsset} into live scene content (§78).
 *
 * Fresh nodes and materials per call over shared geometry, textures, and
 * clips — the module header states the sharing rule and the node shapes.
 * Ignored material texture slots (recorded by the parse tier) are §85-warned
 * here, once per material, because instantiation is where a picture becomes
 * wrong if nobody says so.
 *
 * @param asset - A loaded, undisposed glTF asset.
 * @param options - Optional bound on additional live nodes created for repeated scene roots.
 * @returns The instantiated scene content.
 * @throws FourError `INVALID_APPLICATION_STATE` for a disposed asset.
 * @throws FourError `ASSET_LOAD_FAILED` for a node hierarchy deeper than
 * `MAXIMUM_HIERARCHY_DEPTH` levels.
 */
export function instantiateGltf(
  asset: GltfAsset,
  options: { maximumSceneCopies?: number } = {},
): GltfInstance {
  return createInstance(
    asset,
    options.maximumSceneCopies ?? 100_000,
    sharedResources,
  );
}

/**
 * @internal Editable wrappers can replace and dispose their original native
 * streams. Give each editable document a private table, including when a
 * caller also has a native instance of the same parsed asset.
 */
export function instantiateEditableGltf(asset: GltfAsset) {
  const cache: typeof sharedResources = new WeakMap();
  const instance = createInstance(asset, 100_000, cache);
  // Join the original primitive to its draw without retaining a second
  // reference to the native resources for the document.
  const { geometries } = cache.get(asset)!;
  const records = new Map<BufferGeometry, GltfPrimitiveRecord>();
  for (const [meshIndex, mesh] of asset.meshes.entries())
    for (const [index, primitive] of mesh.primitives.entries())
      records.set(geometries[meshIndex][index], primitive);
  return { instance, records };
}

function createInstance(
  asset: GltfAsset,
  remainingCopies: number,
  cache: typeof sharedResources,
): GltfInstance {
  if (!Number.isSafeInteger(remainingCopies) || remainingCopies < 0)
    throw new RangeError(
      "maximumSceneCopies must be a nonnegative safe integer.",
    );
  if (asset.isDisposed) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `Cannot instantiate glTF "${asset.url}": the asset has been disposed (§83).`,
      { context: { url: asset.url } },
    );
  }
  requireBoundedDepth(asset);
  const resources = resourcesFor(asset, cache);
  const owned: Disposable[] = [];
  const lifetime = {
    owned,
    disposed: false,
    dispose() {
      if (lifetime.disposed) return;
      lifetime.disposed = true;
      try {
        disposeAll(owned);
      } finally {
        owned.length = 0;
        if (--resources.references === 0) {
          cache.delete(asset);
          releaseBuffers(resources);
        }
      }
    },
  };
  try {
    return assemble(asset, resources, remainingCopies, lifetime);
  } catch (error) {
    lifetime.dispose();
    throw error;
  }
}

function assemble(
  asset: GltfAsset,
  resources: SharedResources,
  remainingCopies: number,
  lifetime: Disposable & { owned: Disposable[]; disposed: boolean },
): GltfInstance {
  function createMaterial(options: StandardMaterialOptions) {
    const material = new StandardMaterial(options);
    lifetime.owned.push(material);
    return material;
  }

  // Fresh materials per call (mutable state; module header). The default
  // material — glTF's own: white, metallic 1, roughness 1 — is created only
  // when a primitive needs it, and shared within the call.
  const materials: StandardMaterial[] = [];
  const flat = new Set<number | null>(),
    smooth = new Set<number | null>();
  for (const mesh of asset.meshes) {
    for (const primitive of mesh.primitives) {
      if (primitive.mode === "triangles" && !primitive.gaussianSplats) {
        const set = primitive.normals ? smooth : flat;
        set.add(primitive.material);
        for (const index of primitive.materialVariants?.values() ?? [])
          set.add(index);
      }
    }
  }
  const materialOptions = asset.materials.map((record, index) => ({
    flatShading: flat.has(index) && !smooth.has(index),
    textureTransforms: materialTextureTransforms(record),
    vertexColors: true,
    unlit: record.unlit,
    side: record.doubleSided ? ("double" as const) : ("front" as const),
    baseColor: record.baseColor,
    metalness: record.metalness,
    diffuseRoughness: record.diffuseRoughness,
    diffuseRoughnessMap:
      record.diffuseRoughnessTexture == null
        ? null
        : resources.textures[record.diffuseRoughnessTexture],

    ior: record.ior ?? 1.5,
    specularIntensity: record.specularIntensity,
    specularColor: record.specularColor,
    specularIntensityMap:
      record.specularTexture == null
        ? null
        : resources.textures[record.specularTexture],
    specularColorMap:
      record.specularColorTexture == null
        ? null
        : resources.textures[record.specularColorTexture],
    diffuseTransmission: record.diffuseTransmission,
    diffuseTransmissionColor: record.diffuseTransmissionColor,
    diffuseTransmissionMap:
      record.diffuseTransmissionTexture == null
        ? null
        : resources.textures[record.diffuseTransmissionTexture],
    diffuseTransmissionColorMap:
      record.diffuseTransmissionColorTexture == null
        ? null
        : resources.textures[record.diffuseTransmissionColorTexture],
    anisotropy: record.anisotropy,
    anisotropyRotation: -(record.anisotropyRotation ?? 0),
    anisotropyMapFlipY: true,
    anisotropyMap:
      record.anisotropyTexture == null
        ? null
        : resources.textures[record.anisotropyTexture],
    iridescence: record.iridescence,
    iridescenceIOR: record.iridescenceIOR,
    iridescenceThicknessRange: record.iridescenceThicknessRange,
    iridescenceMap:
      record.iridescenceTexture == null
        ? null
        : resources.textures[record.iridescenceTexture],
    iridescenceThicknessMap:
      record.iridescenceThicknessTexture == null
        ? null
        : resources.textures[record.iridescenceThicknessTexture],
    sheenColor: record.sheenColor,
    sheenRoughness: record.sheenRoughness,
    sheenColorMap:
      record.sheenColorTexture == null
        ? null
        : resources.textures[record.sheenColorTexture],
    sheenRoughnessMap:
      record.sheenRoughnessTexture == null
        ? null
        : resources.textures[record.sheenRoughnessTexture],
    dispersion: record.dispersion,
    thickness: record.thickness,
    attenuationColor: record.attenuationColor,
    attenuationDistance: record.attenuationDistance,
    thicknessMap:
      record.thicknessTexture == null
        ? null
        : resources.textures[record.thicknessTexture],
    transmission: record.transmission ?? 0,
    transmissionMap:
      record.transmissionTexture == null
        ? null
        : resources.textures[record.transmissionTexture],
    clearcoat: record.clearcoat ?? 0,
    clearcoatNormalScale: record.clearcoatNormalScale,
    clearcoatMap:
      record.clearcoatTexture == null
        ? null
        : resources.textures[record.clearcoatTexture],
    clearcoatRoughnessMap:
      record.clearcoatRoughnessTexture == null
        ? null
        : resources.textures[record.clearcoatRoughnessTexture],
    clearcoatNormalMap:
      record.clearcoatNormalTexture == null
        ? null
        : resources.textures[record.clearcoatNormalTexture],
    clearcoatRoughness: record.clearcoatRoughness ?? 0,
    roughness: record.roughness,
    emissive: record.emissive,
    transparent: record.transparent,
    alphaCutoff: record.alphaCutoff,
    map:
      record.baseColorTexture === null
        ? null
        : resources.textures[record.baseColorTexture],
    metalRoughnessMap:
      record.metallicRoughnessTexture === null
        ? null
        : resources.textures[record.metallicRoughnessTexture],
    normalScale: record.normalScale,
    normalMapFlipY: true,
    clearcoatNormalMapFlipY: true,
    occlusionStrength: record.occlusionStrength,
    heightMapped: record.heightMapped,
    normalMap:
      record.normalTexture === null
        ? null
        : resources.textures[record.normalTexture],
    occlusionMap:
      record.occlusionTexture === null
        ? null
        : resources.textures[record.occlusionTexture],
    emissiveMap:
      record.emissiveTexture === null
        ? null
        : resources.textures[record.emissiveTexture],
  }));
  for (const options of materialOptions)
    materials.push(createMaterial(options));
  const defaultOptions = {
    vertexColors: true,
    metalness: 1,
    roughness: 1,
    flatShading: flat.has(null) && !smooth.has(null),
  };
  let defaultMaterial: StandardMaterial | undefined;
  const facetedMaterials = new Map<number | null, StandardMaterial>();
  const materialFor = (
    index: number | null,
    flatShading: boolean,
  ): StandardMaterial => {
    const base =
      index === null
        ? (defaultMaterial ??= createMaterial(defaultOptions))
        : materials[index];
    if (!flatShading || base.flatShading) return base;
    let variant = facetedMaterials.get(index);
    if (!variant) {
      variant = createMaterial({
        ...(index === null ? defaultOptions : materialOptions[index]),
        flatShading: true,
      });
      facetedMaterials.set(index, variant);
    }
    return variant;
  };

  // Which nodes are joints of any skin — those instantiate as Bones.
  const jointNodes = new Set<number>();
  for (const skin of asset.skins) {
    for (const joint of skin.joints) {
      jointNodes.add(joint);
    }
  }

  // --- nodes, one engine node per glTF node (module header) -------------
  const cameras: Camera[] = [];
  const namesByMesh = new Map<number, ReadonlyMap<string, number>>();
  const tintedMaterials = new Map<string, StandardMaterial>();
  const basicMaterials = new Map<number | null, StandardMaterial>();
  function basicOptions(index: number | null) {
    const source = index === null ? undefined : materialOptions[index];
    return {
      unlit: true,
      vertexColors: true,
      baseColor: source?.baseColor,
      textureTransforms: source?.textureTransforms,
      map: source?.map,
      side: source?.side,
      transparent: source?.transparent,
      alphaCutoff: source?.alphaCutoff,
    };
  }
  function basicMaterial(index: number | null): StandardMaterial {
    let material = basicMaterials.get(index);
    if (!material) {
      material = createMaterial(basicOptions(index));
      basicMaterials.set(index, material);
    }
    return material;
  }
  const switches: ((name: string | null) => void)[] = [];
  const buildNode = (i: number) => {
    const record = asset.nodes[i];
    const skinned = record.skin !== null;
    const buildMeshes = (): (Mesh<StandardMaterial> | GaussianSplatMesh)[] => {
      if (record.mesh === null) {
        return [];
      }
      const meshRecord = asset.meshes[record.mesh];
      const built: (Mesh<StandardMaterial> | GaussianSplatMesh)[] = [];
      for (let p = 0; p < meshRecord.primitives.length; p += 1) {
        const splats = meshRecord.primitives[p].gaussianSplats;
        const materialIndex = meshRecord.primitives[p].material;
        const instances = record.instances;
        const count = instances?.count ?? 1;
        const colors = instances?.attributes.get("_COLOR_0");
        const basic = meshRecord.primitives[p].mode !== "triangles";
        const flatShading = !basic && !meshRecord.primitives[p].normals;
        const base = splats
          ? undefined
          : basic
            ? basicMaterial(materialIndex)
            : materialFor(materialIndex, flatShading);
        for (let instance = 0; instance < count; instance++) {
          const mesh = splats
            ? new GaussianSplatMesh(splats)
            : new Mesh(
                resources.geometries[record.mesh][p],
                base!,
                skinned ? { frustumCulled: false } : {},
              );
          lifetime.owned.push(mesh);
          if (mesh instanceof GaussianSplatMesh) {
            if (colors) {
              const stride = colors.length / count;
              const offset = instance * stride;
              mesh.material.setColor(
                colors[offset],
                colors[offset + 1],
                colors[offset + 2],
                stride === 4 ? colors[offset + 3] : 1,
              );
            }
          } else if (colors || meshRecord.primitives[p].materialVariants) {
            const variants = meshRecord.primitives[p].materialVariants;
            const resolve = (index: number | null) => {
              const source = basic
                ? basicMaterial(index)
                : materialFor(index, flatShading);
              if (!colors) return source;
              const stride = colors.length / count;
              const offset = instance * stride;
              const red = colors[offset],
                green = colors[offset + 1],
                blue = colors[offset + 2],
                alpha = stride === 4 ? colors[offset + 3] : 1;
              const key = [
                index,
                basic,
                flatShading,
                red,
                green,
                blue,
                alpha,
              ].join(",");
              let material = tintedMaterials.get(key);
              if (!material) {
                const [r, g, b, a] = source.baseColor;
                material = createMaterial({
                  ...(basic
                    ? basicOptions(index)
                    : index === null
                      ? { vertexColors: true, metalness: 1, roughness: 1 }
                      : materialOptions[index]),
                  flatShading,
                  baseColor: [r * red, g * green, b * blue, a * alpha],
                });
                tintedMaterials.set(key, material);
              }
              return material;
            };
            const original = resolve(materialIndex);
            mesh.material = original;
            if (variants)
              switches.push((name) => {
                const index = name === null ? undefined : variants.get(name);
                mesh.material = index === undefined ? original : resolve(index);
              });
          }
          if (instances) {
            mesh.metadata.gltfInstanceIndex = instance;
            for (const [name, values] of instances.attributes) {
              const size = values.length / count,
                start = instance * size;
              if (name === "TRANSLATION")
                mesh.transform.position.set(
                  values[start],
                  values[start + 1],
                  values[start + 2],
                );
              else if (name === "SCALE")
                mesh.transform.scale.set(
                  values[start],
                  values[start + 1],
                  values[start + 2],
                );
              else if (name === "ROTATION")
                mesh.transform.rotation
                  .set(
                    values[start],
                    values[start + 1],
                    values[start + 2],
                    values[start + 3],
                  )
                  .normalize();
              else
                Object.defineProperty(mesh.metadata, name, {
                  value: Array.from(values.subarray(start, start + size)),
                  enumerable: true,
                  writable: true,
                  configurable: true,
                });
            }
          }
          built.push(mesh);
        }
      }
      return built;
    };

    const camera =
      record.camera === undefined
        ? null
        : instantiateCamera(asset.cameras[record.camera]);

    const meshes = buildMeshes();
    let node: Node;
    if (jointNodes.has(i)) {
      node = new Bone();
    } else if (meshes.length === 1 && !record.instances) {
      node = meshes[0];
    } else if (meshes.length === 0 && camera) {
      node = camera;
    } else {
      node = new Group();
    }
    for (const mesh of meshes) if (mesh !== node) node.add(mesh);
    if (record.light !== undefined) {
      const options = asset.lights[record.light];
      let light: Node;
      switch (options.type) {
        case "directional":
          light = new DirectionalLight(options);
          break;
        case "point":
          light = new PointLight(options);
          break;
        case "spot":
          light = new SpotLight(options);
          break;
      }
      light.name = options.name;
      node.add(light);
    }
    if (camera && camera !== node) node.add(camera);
    node.name = record.name || (node === camera ? camera.name : "");
    if (record.customExtensions !== undefined)
      node.metadata["gltfExtensions"] = editableExtras(record.customExtensions);
    if (record.extras !== undefined)
      node.metadata["gltfExtras"] = editableExtras(record.extras);
    let sharedWeights: Float32Array | undefined;
    // The loader refuses differing `targets.length` across a mesh's
    // primitives, so one count sizes the array every Mesh of this node shares.
    const meshTargetCount = morphCountOf(asset, i);
    const authoredWeights =
      record.morphWeights ??
      (record.mesh === null
        ? undefined
        : asset.meshes[record.mesh].morphWeights);
    const extras =
      record.mesh === null ? undefined : asset.meshes[record.mesh].extras;
    const candidates =
      extras && typeof extras === "object" && "targetNames" in extras
        ? extras.targetNames
        : undefined;
    const names: readonly string[] | undefined =
      Array.isArray(candidates) &&
      candidates.length === meshTargetCount &&
      candidates.every((n: unknown) => typeof n === "string")
        ? candidates
        : undefined;
    for (const mesh of meshes) {
      if (meshTargetCount !== null) {
        sharedWeights ??=
          authoredWeights?.slice() ?? new Float32Array(meshTargetCount);
        mesh.addComponent(new MorphWeights(sharedWeights, names));
      }
    }

    let indices: ReadonlyMap<string, number> | undefined;
    if (sharedWeights && record.mesh !== null) {
      indices = namesByMesh.get(record.mesh);
      if (!indices) {
        const lookup = new Map<string, number>();
        for (let j = 0; j < sharedWeights.length; j++)
          lookup.set(names?.[j] ?? String(j), j);
        namesByMesh.set(record.mesh, lookup);
        indices = lookup;
      }
    }

    if (record.matrix !== null) {
      matrixScratch
        .fromArray(record.matrix)
        .decompose(
          node.transform.position,
          node.transform.rotation,
          node.transform.scale,
        );
    } else {
      node.transform.position.set(
        record.translation[0],
        record.translation[1],
        record.translation[2],
      );
      node.transform.rotation.set(
        record.rotation[0],
        record.rotation[1],
        record.rotation[2],
        record.rotation[3],
      );
      node.transform.scale.set(
        record.scale[0],
        record.scale[1],
        record.scale[2],
      );
    }
    return {
      node,
      meshes,
      weights: sharedWeights ?? null,
      indices: indices ?? null,
      camera,
    };
  };
  const records = asset.nodes.map((_, index) => buildNode(index));
  type InstanceNode = (typeof records)[number];
  const nodes = records.map((record) => record.node);
  const morphWeights = records.map((record) => record.weights);
  const morphTargetIndices = records.map((record) => record.indices);
  for (const { camera } of records) if (camera) cameras.push(camera);

  // --- hierarchy, in file order (§33) -----------------------------------
  function attachChildren(
    i: number,
    node: Node,
    at: (index: number) => InstanceNode,
  ): void {
    const record = asset.nodes[i];
    const extras = record.extras;
    if (
      record.children.length === 1 &&
      extras &&
      typeof extras === "object" &&
      "pivot" in extras
    ) {
      const pivot = extras.pivot;
      const child = at(record.children[0]).node;
      const offset = child.transform.position;
      // The r187 exporter wraps a pivoted object in a container and moves its
      // contents by -pivot. A generic application-defined pivot has no such contract.
      if (
        Array.isArray(pivot) &&
        pivot.length === 3 &&
        pivot[0] === -offset.x &&
        pivot[1] === -offset.y &&
        pivot[2] === -offset.z
      ) {
        const transform = node.transform;
        transform.pivot.set(-offset.x, -offset.y, -offset.z);
        transform.position.sub(transform.pivot);
        offset.set(0, 0, 0);
      }
    }
    for (const child of record.children) {
      node.add(at(child).node);
    }
  }

  const original = (i: number) => records[i];
  for (let i = 0; i < records.length; i++)
    attachChildren(i, nodes[i], original);

  function bindSkin(
    i: number,
    at: (index: number) => InstanceNode,
    cache: Map<number, Skeleton>,
  ): void {
    const skin = asset.nodes[i].skin;
    if (skin === null) return;
    let skeleton = cache.get(skin);
    if (!skeleton) {
      const { joints, inverseBindMatrices } = asset.skins[skin];
      skeleton = new Skeleton(
        joints.map((j) => at(j).node),
        inverseBindMatrices ?? undefined,
      );
      cache.set(skin, skeleton);
    }
    for (const mesh of at(i).meshes)
      if (mesh.bindGeometry.joints !== undefined) mesh.skeleton = skeleton;
  }
  const originalSkins = new Map<number, Skeleton>();
  for (let i = 0; i < records.length; i++) bindSkin(i, original, originalSkins);

  const scenes = asset.scenes.map((scene) => {
    const group = new Group();
    group.name = scene.name;
    if (scene.extras !== undefined)
      group.metadata["gltfExtras"] = editableExtras(scene.extras);
    if (scene.customExtensions !== undefined)
      group.metadata["gltfExtensions"] = editableExtras(scene.customExtensions);
    return group;
  });
  const sceneCopies = new Map<number, Map<number, InstanceNode>>();
  // Keep the default scene directly addressable through the instance's node array.
  const order = scenes.map((_, i) => i);
  if (asset.defaultScene !== null && asset.defaultScene !== 0) {
    order.splice(asset.defaultScene, 1);
    order.unshift(asset.defaultScene);
  }
  for (const sceneIndex of order) {
    const roots = asset.scenes[sceneIndex].nodes;
    const pending = roots.filter((root) => nodes[root].parent !== null);
    const copies = new Map<number, InstanceNode>();
    const at = (i: number) => copies.get(i) ?? records[i];
    while (pending.length) {
      const i = pending.pop()!;
      // Include engine children emitted for primitives, instances, cameras and lights.
      const emitted =
        1 + records[i].node.children.length - asset.nodes[i].children.length;
      if (emitted > remainingCopies)
        throw new RangeError(
          "Repeated glTF scene roots exceed maximumSceneCopies.",
        );
      remainingCopies -= emitted;
      copies.set(i, buildNode(i));
      for (const child of asset.nodes[i].children) pending.push(child);
    }
    if (copies.size) {
      sceneCopies.set(sceneIndex, copies);
      for (const [i, copy] of copies) attachChildren(i, copy.node, at);
      const skins = new Map<number, Skeleton>();
      // A fresh mesh can use joints in a different root of this scene.
      const visit = [...roots];
      while (visit.length) {
        const i = visit.pop()!;
        bindSkin(i, at, skins);
        for (const child of asset.nodes[i].children) visit.push(child);
      }
    }
    for (const root of roots) scenes[sceneIndex].add(at(root).node);
  }

  return {
    dispose: () => lifetime.dispose(),
    materialVariants: asset.materialVariants,
    selectMaterialVariant(name) {
      if (lifetime.disposed)
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "Cannot switch materials on a disposed glTF instance.",
        );
      if (name !== null && !asset.materialVariants.includes(name))
        throw new RangeError("Unknown glTF material variant.");
      for (const apply of switches) apply(name);
    },
    scene: asset.defaultScene === null ? null : scenes[asset.defaultScene],
    scenes,
    getSceneAnimationTarget(sceneIndex) {
      if (!scenes[sceneIndex])
        throw new RangeError("Unknown glTF scene index.");
      const copies = sceneCopies.get(sceneIndex);
      if (!copies) return { nodes, morphWeights };
      const sceneNodes = nodes.slice(),
        sceneWeights = morphWeights.slice();
      for (const [i, copy] of copies) {
        sceneNodes[i] = copy.node;
        sceneWeights[i] = copy.weights;
      }
      return { nodes: sceneNodes, morphWeights: sceneWeights };
    },
    cameras,
    nodes,
    materials,
    animations: resources.clips,
    morphWeights,
    morphTargetIndices,
  };
}
