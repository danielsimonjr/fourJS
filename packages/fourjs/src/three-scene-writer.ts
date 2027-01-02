import { writeThreeAnimationClip, type AnimationClip } from "@fourjs/animation";
import { writeThreeBlending } from "./three-blending.js";
import { writeThreePhysicalMaterial } from "./three-physical-material.js";
import { readNodeMaterialSource, writeEmission } from "./three-node-export.js";
import { ThreeToonNodeMaterial } from "./three-toon-node-material.js";
import { ThreeShadowNodeMaterial } from "./three-shadow-node-material.js";
import type { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  writeThreeMorphIndices,
  writeThreeGeometryMorphs,
} from "./three-morph-weights.js";
import {
  Material,
  PointMaterial,
  ShadowMaterial,
  SpriteMaterial,
  STANDARD_TEXTURE_SLOTS,
  StandardMaterial,
  ToonMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { writeThreeColor as color } from "./three-color.js";
import { createThreeEnvironmentWriter } from "./three-environment-writer.js";
import { finiteScaled, writeThreeLight } from "./three-light-writer.js";

import {
  Fog,
  FogExp2,
  BatchedMesh,
  Mesh,
  PointCloud,
  Renderable,
  Sprite,
  type Texture,
  getSceneFog,
} from "@fourjs/render";
import {
  threePrimitiveSources,
  threeAuthoredGeometry,
  threeLineDashPatterns,
} from "./three-instance-sources.js";
import { importedNodeAnimations } from "./three-object-data.js";
import {
  Bone,
  BundleGroup,
  Group,
  isLODGroup,
  MorphWeights,
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  type Node,
  type Skeleton,
  type LightImageTexture,
} from "@fourjs/scene";

import {
  threeInstanceExport,
  threeSkinBinding,
  threeSkeletonId,
} from "./three-object-rigs.js";
import { ThreeSpriteMaterial } from "./three-sprite-material.js";
import { threeBatchExport } from "./three-batch.js";
import { threeCameraLens, threeNodeUp } from "./three-camera-writer.js";

type Fields = Record<string, unknown>;

/** Optional Three material records for authored shaders and external assets. */
export interface ThreeSceneWriteOptions {
  /** Override a material record. On standard or unlit meshes, fields() retains
   * native scalar and color settings for use with caller-supplied texture IDs. */
  material?: (source: Material, fields: () => Fields) => Fields;
  /** Clips attached to each exported node, in playback order. An entry replaces any imported attachment. */
  nodeAnimations?: ReadonlyMap<Node, readonly AnimationClip[]>;
  /** Chooses whose last level selection to serialize for multi-camera LODs. Defaults to the most recently updated view. */
  lodView?: Node;
  /** UUID in the supplied texture definitions for a mapped spotlight. Defaults to its native resource ID. */
  lightTexture?: (source: LightImageTexture) => string;
  /** Supplies a Three texture UUID from the texture and image tables for externally stored scene backgrounds or lighting. */
  sceneTexture?: (source: Texture) => string | undefined;
  textures?: readonly Fields[];
  images?: readonly Fields[];
}

function attributeRecord(attribute: BufferAttribute) {
  if (attribute.rate !== "vertex")
    throw new TypeError(
      "Three static scene export requires vertex attributes.",
    );
  const array = attribute.isFloat16BufferAttribute
    ? attribute.toFloat32()
    : attribute.array;
  return {
    itemSize: attribute.itemSize,
    type: array.constructor.name,
    array: Array.from(array),
    normalized: !attribute.isFloat16BufferAttribute && attribute.normalized,
    ...(attribute.webglUsage !== undefined && { usage: attribute.webglUsage }),
  };
}

function geometryRecord(g: BufferGeometry): Fields {
  const attributes: Fields = {};
  const put = (
    name: string,
    itemSize: number,
    array: Float32Array | Uint16Array | undefined,
    usage?: number,
  ) => {
    if (array)
      attributes[name] = {
        itemSize,
        type: array.constructor.name,
        array: Array.from(array),
        normalized: false,
        ...(usage !== undefined && { usage }),
      };
  };
  put("position", 3, g.positions, g.webglUsage?.positions);
  put("normal", 3, g.normals, g.webglUsage?.normals);
  put("color", 4, g.colors, g.webglUsage?.colors);
  put("uv", 2, g.uvs, g.webglUsage?.uvs);
  put("uv1", 2, g.uvs1, g.webglUsage?.uvs);
  put("tangent", 4, g.tangents, g.webglUsage?.tangents);
  put("skinIndex", 4, g.joints, g.webglUsage?.joints);
  put("skinWeight", 4, g.weights, g.webglUsage?.weights);
  for (const [name, attribute] of g.attributes?.entries() ?? []) {
    if (g.morphColors?.names.includes(name)) continue;
    const key = attribute.semantic ?? name;
    if (Object.hasOwn(attributes, key))
      throw new Error("Duplicate geometry attribute: " + key);
    attributes[key] = attributeRecord(attribute);
  }
  const data: Fields = { attributes };
  if (g.indices)
    data.index = {
      type: g.indices.constructor.name,
      array: Array.from(g.indices),
    };
  if (g.groups.length) data.groups = g.groups.map((group) => ({ ...group }));
  const morphs: Record<string, Fields[]> = {};
  const relative = g.morphColors?.relative ?? false;
  if (g.morphColors) {
    morphs.color = g.morphColors.names.map((name) => {
      const attribute = g.getAttribute(name);
      if (!attribute)
        throw new TypeError("Missing color morph target: " + name);
      return attributeRecord(attribute);
    });
  }
  if (g.positions1) {
    const poses = [
      { positions: g.positions1, normals: g.normals1, tangents: g.tangents1 },
      ...(g.extraMorphTargets ?? []),
    ];
    for (const [stream, semantic] of [
      ["positions", "position"],
      ["normals", "normal"],
      ["tangents", "tangent"],
    ] as const) {
      if (!poses.some((pose) => pose[stream])) continue;
      const base = g[stream];
      morphs[semantic] = poses.map((pose) => {
        const array = pose[stream] ?? base;
        if (!array)
          throw new TypeError("Missing base stream for morph target.");
        const values =
          stream === "tangents" && !pose.tangents
            ? Array.from(array).filter((_, i) => i % 4 !== 3)
            : Array.from(array);
        if (relative) {
          if (!base)
            throw new TypeError(
              "Missing base stream for relative morph target.",
            );
          for (let i = 0; i < values.length; i++) {
            const j =
              stream === "tangents" ? Math.floor(i / 3) * 4 + (i % 3) : i;
            values[i] -= base[j];
          }
        }
        return {
          type: "Float32Array",
          itemSize: 3,
          array: values,
          normalized: false,
        };
      });
    }
  }
  if (Object.keys(morphs).length) {
    data.morphAttributes = writeThreeGeometryMorphs(g, morphs);
    data.morphTargetsRelative = relative;
  }
  return { uuid: g.id, type: "BufferGeometry", data };
}

function isWriterMaterial(value: unknown): value is Material {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "kind" in value &&
    typeof value.kind === "string"
  );
}

function writerMaterialOrMissing(value: unknown): Material {
  // Preserve the original call for a missing or non-material sprite material.
  return value as Material;
}

function materialRecord(
  m: Material,
  mode: string,
  imported?: Fields,
  externalMaps = false,
): Fields {
  let record: Fields;
  if (imported) record = imported;
  else if (m instanceof SpriteMaterial) {
    // An imported record without a map mints a white texel; exporting it again
    // must not invent a texture that r187's SpriteMaterial never had.
    if (!(m instanceof ThreeSpriteMaterial) || !m.generatedTexture)
      throw new TypeError(
        "Supply a material record and texture definitions for sprite textures.",
      );
    record = {
      type: "SpriteMaterial",
      color: color(m.tint),
      opacity: m.opacity * m.tint[3],
      rotation: m.rotation,
      sizeAttenuation: m.sizeAttenuation,
    };
  } else if (m instanceof PointMaterial && mode === "points") {
    if (m.map)
      throw new TypeError(
        "Supply a material record and texture definitions for mapped point materials.",
      );
    record = {
      type: "PointsMaterial",
      color: color(m.baseColor),
      opacity: m.opacity * m.baseColor[3],
      vertexColors: m.vertexColors,
      size: m.size,
      sizeAttenuation: m.sizeAttenuation,
    };
  } else if (m instanceof UnlitMaterial) {
    if (!externalMaps && m.map)
      throw new TypeError(
        "Supply a material record and texture definitions for mapped materials.",
      );
    const dash = threeLineDashPatterns.get(m);
    record = {
      type:
        mode === "points"
          ? "PointsMaterial"
          : dash
            ? "LineDashedMaterial"
            : mode === "lines"
              ? "LineBasicMaterial"
              : "MeshBasicMaterial",
      color: color(m.color),
      opacity: m.opacity * m.color[3],
      vertexColors: m.vertexColors,
      ...(dash && {
        dashSize: dash[0],
        gapSize: dash[1],
        scale: dash[2],
      }),
    };
  } else if (m instanceof ShadowMaterial && mode === "triangles") {
    if (m.map)
      throw new TypeError(
        "Three ShadowMaterial cannot represent a receiver texture.",
      );
    record = {
      ...(m instanceof ThreeShadowNodeMaterial
        ? { type: "ShadowNodeMaterial", inputNodes: {} }
        : { type: "ShadowMaterial" }),
      color: color(m.color),
      opacity: m.opacity * m.color[3],
    };
  } else if (m instanceof StandardMaterial && mode === "triangles") {
    if (
      !externalMaps &&
      (STANDARD_TEXTURE_SLOTS.some((slot) => m[slot]) ||
        m.roughnessMap ||
        (m instanceof ToonMaterial && m.gradientMap) ||
        m.lightMap)
    )
      throw new TypeError(
        "Supply a material record and texture definitions for mapped materials.",
      );
    record = {
      type: m.unlit
        ? "MeshBasicMaterial"
        : m instanceof ThreeToonNodeMaterial
          ? "MeshToonNodeMaterial"
          : m instanceof ToonMaterial
            ? "MeshToonMaterial"
            : "MeshStandardMaterial",
      ...(m instanceof ThreeToonNodeMaterial && { inputNodes: {} }),
      color: color(m.baseColor),
      opacity: m.opacity * m.baseColor[3],
      ...(!m.unlit &&
        !(m instanceof ToonMaterial) && {
          ...writeThreePhysicalMaterial(m),
          metalness: m.metalness,
          roughness: m.roughness,
        }),
      vertexColors: m.vertexColors,
      alphaTest: m.alphaCutoff ?? 0,
      alphaHash: m.alphaHash,
      flatShading: m.flatShading,
    };
    if (!m.unlit) writeEmission(record, m.emissive);
  } else
    throw new TypeError("Supply a Three material record for this surface.");
  writeThreeBlending(m, record);
  return {
    ...record,
    side: ["front", "back", "double"].indexOf(m.side),
    ...(imported || m.visible === false ? { visible: m.visible } : {}),
    transparent: m.transparent,
    depthTest: m.depthTest,
    depthWrite: m.depthWrite,
    ...(m.forceSinglePass && { forceSinglePass: true }),
    colorWrite: m.colorWrite,
    alphaToCoverage: m.alphaToCoverage,
    depthFunc: [
      "never",
      "always",
      "less",
      "lequal",
      "equal",
      "gequal",
      "greater",
      "notequal",
    ].indexOf(m.depthFunc),
  };
}

/** Exports native scene hierarchies and indexed surface assets for Three.js ObjectLoader. */
export function writeThreeObject(
  root: Node,
  options: ThreeSceneWriteOptions = {},
) {
  const geometries = new Map<BufferGeometry, Fields>();
  const materials = new Map<Material, Fields>();
  const nodes = new Map<unknown, Fields>();
  const textures = new Map<unknown, Fields>(
    (options.textures ?? []).map((t) => [t.uuid, t]),
  );
  const images = new Map<unknown, Fields>(
    (options.images ?? []).map((t) => [t.uuid, t]),
  );
  const writeEnvironment = createThreeEnvironmentWriter(
    textures,
    images,
    options.sceneTexture,
  );
  const rigs = new Map<
    Skeleton,
    { uuid: string; bones: string[]; boneInverses: number[][] }
  >();
  const animations = new Map<
    AnimationClip,
    ReturnType<typeof writeThreeAnimationClip>
  >();
  const animationIds = new Set<string>();
  function animationId(clip: AnimationClip): string {
    let record = animations.get(clip);
    if (!record) {
      record = writeThreeAnimationClip(clip);
      if (animationIds.has(record.uuid))
        throw new RangeError(
          "Conflicting Three animation clip UUID: " + record.uuid,
        );
      animationIds.add(record.uuid);
      animations.set(clip, record);
    }
    return record.uuid;
  }
  const emitted = new Set<Node>();
  function materialRecordFor(m: Material, mode: string) {
    if (!materials.has(m)) {
      const source = !options.material ? readNodeMaterialSource(m) : undefined;
      if (source) {
        for (const record of source.nodes) {
          const prior = nodes.get(record.uuid);
          if (prior && JSON.stringify(prior) !== JSON.stringify(record))
            throw new RangeError(
              "Conflicting Three graph node UUID: " + String(record.uuid),
            );
          nodes.set(record.uuid, record);
        }
        for (const [target, records] of [
          [textures, source.textures],
          [images, source.images],
        ] as const)
          for (const record of records)
            if (!target.has(record.uuid))
              target.set(record.uuid, structuredClone(record));
        for (const uuid of source.textureIds) {
          const texture = textures.get(uuid);
          if (
            !texture ||
            (typeof texture.image === "string" && !images.has(texture.image))
          )
            throw new TypeError(
              "Supply Three texture and image records for external material resources: " +
                uuid,
            );
        }
      }
      materials.set(m, {
        ...(options.material
          ? options.material(m, () => materialRecord(m, mode, undefined, true))
          : materialRecord(m, mode, source?.material)),
        uuid: m.id,
      });
    }
    return m.id;
  }
  function assets(
    result: Fields,
    g: BufferGeometry,
    slots: Material | readonly Material[],
    mode: string = g.mode,
  ) {
    if (!geometries.has(g)) geometries.set(g, geometryRecord(g));
    const material = (m: Material) => materialRecordFor(m, mode);
    result.geometry = g.id;
    result.material =
      slots instanceof Material ? material(slots) : slots.map(material);
  }
  /** Writes the per-draw morph pose; shared by surfaces, lines and point clouds. */
  function writeMorphWeights(result: Fields, node: Node) {
    const weights = node.getComponent(MorphWeights);
    if (!weights) return;
    result.morphTargetInfluences = Array.from(weights.weights);
    const names = writeThreeMorphIndices(weights);
    if (names) result.morphTargetDictionary = { ...names };
  }
  function encode(node: Node): Fields {
    emitted.add(node);
    node.transform.updateLocalMatrix();
    const result: Fields = {
      uuid: node.id,
      name: node.name,
      visible: node.visible,
      layers: node.layers,
      matrix: Array.from(node.transform.localMatrix.elements),
      up: threeNodeUp(node),
      matrixAutoUpdate: node.transform.matrixAutoUpdate,
    };
    const clips =
      options.nodeAnimations?.get(node) ?? importedNodeAnimations.get(node);
    if (clips?.length) result.animations = clips.map(animationId);
    const { pivot } = node.transform;
    if (pivot.x !== 0 || pivot.y !== 0 || pivot.z !== 0)
      result.pivot = [pivot.x, pivot.y, pivot.z];
    if (Object.keys(node.metadata).length)
      result.userData = structuredClone(node.metadata);
    let children = node.children;
    const instances = threeInstanceExport(node);
    if (instances) {
      Object.assign(result, instances.fields);
      assets(result, instances.geometry, instances.materials);
      children = instances.children;
    } else if (node instanceof BatchedMesh) {
      const batch = threeBatchExport(node as BatchedMesh<Material>);
      Object.assign(result, batch.fields);
      assets(result, batch.geometry, batch.material);
      for (const record of batch.textures) textures.set(record.uuid, record);
      for (const record of batch.images) images.set(record.uuid, record);
    } else if (isLODGroup(node)) {
      result.type = "LOD";
      result.autoUpdate = node.autoUpdate;
      result.levels = node.levels.map((level) => ({
        object: level.node.id,
        distance: level.distance,
        hysteresis: level.hysteresis,
      }));
    } else if (node instanceof BundleGroup) {
      result.type = "BundleGroup";
      result.static = node.static;
      result.renderOrder = node.groupRenderOrder ?? 0;
    } else if (node instanceof Group && node.constructor === Group) {
      result.type = node.groupRenderOrder === undefined ? "Object3D" : "Group";
      if (node.groupRenderOrder) result.renderOrder = node.groupRenderOrder;
    } else if (
      node instanceof PerspectiveCamera ||
      node instanceof OrthographicCamera
    )
      Object.assign(result, threeCameraLens(node), {
        type:
          node instanceof PerspectiveCamera
            ? "PerspectiveCamera"
            : "OrthographicCamera",
      });
    else if (node instanceof Bone) result.type = "Bone";
    else if (node instanceof Scene) {
      result.type = "Scene";
      const fog = getSceneFog(node);
      if (fog) {
        const value =
          fog.kind === "linear"
            ? new Fog(fog.color, fog.near, fog.far)
            : new FogExp2(fog.color, fog.density);
        value.name = fog.name ?? "";
        result.fog = value.toJSON();
      }
      writeEnvironment(node, result);
      const ambient = node.ambientLight;
      // Scene ambient irradiance is authored directly, so a non-finite channel
      // would reach JSON as `null` and reload in r187 as zero. The light
      // writer rejects the same shapes for emitter records.
      for (const channel of ambient)
        if (!Number.isFinite(channel))
          throw new RangeError(
            "Three scene ambient JSON requires finite irradiance channels.",
          );
      const peak = Math.max(...ambient);
      if (peak > 0)
        result.children = [
          {
            uuid: node.id + "-ambient",
            type: "AmbientLight",
            color: color(ambient.map((value) => value / peak)),
            intensity: finiteScaled("scene ambient intensity", peak, Math.PI),
          },
        ];
    } else if (node instanceof Sprite) {
      result.type = "Sprite";
      result.center = [node.anchor.x, node.anchor.y];
      const spriteMaterial: unknown = node.material;
      // @fourjs/materials has no isMaterial brand. Narrow on the identity the writer stores.
      // A value that fails the guard still goes through materialRecordFor, which is
      // the existing path for a sprite with no material.
      result.material = materialRecordFor(
        isWriterMaterial(spriteMaterial)
          ? spriteMaterial
          : writerMaterialOrMissing(spriteMaterial),
        "sprite",
      );
      result.frustumCulled = node.frustumCulled;
      result.castShadow = node.castShadow;
      result.receiveShadow = node.receiveShadow;
      result.renderOrder = node.renderOrder;
    } else if (node instanceof PointCloud) {
      // PointCloud keeps the authored point stream, so a shared geometry stays
      // one object whether the record says Points or the legacy PointCloud.
      result.type = "Points";
      const cloud = node as PointCloud,
        authored = threePrimitiveSources.get(cloud.source);
      assets(
        result,
        authored ? authored.geometry : cloud.source,
        cloud.material,
        "points",
      );
      writeMorphWeights(result, node);
      result.frustumCulled = node.frustumCulled;
      result.castShadow = node.castShadow;
      result.receiveShadow = node.receiveShadow;
      result.renderOrder = node.renderOrder;
    } else if (node.constructor === Mesh || node.constructor === Renderable) {
      const mesh = node as Renderable<Material | readonly Material[]>;
      const g = mesh instanceof Mesh ? mesh.bindGeometry : mesh.geometry;
      const slots = mesh.material;

      const authored = threePrimitiveSources.get(g);
      // A strip or loop view carries an expanded index stream; exporting the
      // geometry it was built from reproduces r187's authored record and keeps
      // two draws of one geometry sharing a single object after reload. When the
      // view is a partial interval there is no authored record to point at, and
      // the expanded index stream is already segments — so the exported type
      // must say LineSegments or a reload expands it twice.
      const source = authored ? threeAuthoredGeometry(g) : undefined,
        // The authored primitive record is a point stream, so the material's
        // record mode must come from the draw, not from that stream's mode.
        mode = authored
          ? authored.kind === "points"
            ? "points"
            : "lines"
          : g.mode;
      result.type =
        authored?.kind === "line-strip" && source
          ? "Line"
          : authored?.kind === "line-loop" && source
            ? "LineLoop"
            : mode === "points"
              ? "Points"
              : mode === "lines"
                ? "LineSegments"
                : "Mesh";
      if (mesh instanceof Mesh && mesh.skeleton) {
        const rig = mesh.skeleton;
        if (!g.joints || !g.weights || g.mode !== "triangles")
          throw new TypeError(
            "Three skinned meshes require weighted triangle geometry.",
          );
        let record = rigs.get(rig);
        if (!record) {
          const bones = rig.bones.map((bone) => bone.id);
          record = {
            uuid: threeSkeletonId(rig) ?? "skeleton-" + mesh.id,
            bones,
            boneInverses: bones.map((_, i) =>
              Array.from(rig.inverseBindMatrices.subarray(16 * i, 16 * i + 16)),
            ),
          };
          rigs.set(rig, record);
        }
        const binding = threeSkinBinding(rig, mesh);
        Object.assign(result, {
          type: "SkinnedMesh",
          skeleton: record.uuid,
          bindMode: binding?.detached ? "detached" : "attached",
          bindMatrix: Array.from((binding?.matrix ?? new Matrix4()).elements),
        });
      }
      writeMorphWeights(result, node);
      assets(result, source ?? g, slots, mode);
      result.frustumCulled = mesh.frustumCulled;
      result.castShadow = mesh.castShadow;
      result.receiveShadow = mesh.receiveShadow;
      result.renderOrder = mesh.renderOrder;
    } else if (!writeThreeLight(node, result, options))
      throw new TypeError(
        "Unsupported Three scene export node: " + node.constructor.name,
      );
    const extra = result.children as Fields[] | undefined;
    if (children.length) {
      const serializeLodVisibility =
        isLODGroup(node) &&
        !node.autoUpdate &&
        ((node.initialLevel !== undefined &&
          node.levelIndex(node.initialLevel) > 0) ||
          node.getCurrentLevel(options.lodView) > 0);
      const active = serializeLodVisibility
        ? node.levels[node.getCurrentLevel(options.lodView)]?.node
        : undefined;
      result.children = [
        ...children.map((child) => {
          const entry = encode(child);
          if (
            active &&
            isLODGroup(node) &&
            node.levelIndex(child) >= 0 &&
            child !== active
          )
            entry.visible = false;
          return entry;
        }),
        ...(extra ?? []),
      ];
    }
    return result;
  }
  const object = encode(root);
  for (const rig of rigs.keys())
    if (rig.bones.some((bone) => !emitted.has(bone)))
      throw new RangeError(
        "Three skeleton references a bone outside the exported hierarchy.",
      );
  return {
    metadata: { version: 4.7, type: "Object", generator: "fourJS" },
    object,
    ...(animations.size && { animations: Array.from(animations.values()) }),
    skeletons: Array.from(rigs.values()),
    geometries: Array.from(geometries.values()),
    materials: Array.from(materials.values()),
    ...(nodes.size && { nodes: [...nodes.values()] }),
    textures: textures.size ? [...textures.values()] : options.textures,
    images: images.size ? [...images.values()] : options.images,
  };
}
