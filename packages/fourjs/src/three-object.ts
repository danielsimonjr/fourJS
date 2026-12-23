import { MAXIMUM_HIERARCHY_DEPTH } from "./hierarchy-limit.js";
import { indexThreeShaderNodes } from "./three-shader-node.js";
import {
  threePrimitiveSources,
  threeLineDashPatterns,
} from "./three-instance-sources.js";
import { threeObjectOptics } from "./three-object-optics.js";
import {
  parseThreeAnimationClip,
  setAnimationEulerRotation,
  SceneAnimationTarget,
  type ThreeAnimationClip,
} from "@fourjs/animation";
import { jsonLoader, type AssetLoader } from "@fourjs/assets";
import {
  BufferGeometry,
  expandDrawIndices,
  type ThreeGeometryAsset,
} from "@fourjs/geometry";
import {
  parseObjectGeometry,
  type ThreeGeometryReader,
} from "./three-primitive.js";
import { Matrix4 } from "@fourjs/math";
import { PointMaterial, NodeMaterial } from "@fourjs/materials";
import {
  CameraFacingSprite,
  Mesh,
  PointCloud,
  setSceneFog,
  type Texture,
} from "@fourjs/render";
import {
  readThreeMorphWeights,
  readThreeGeometryMorphNames,
  importedMorphIndices,
} from "./three-morph-weights.js";
import { parseThreeEuler } from "./three-euler.js";
import { bindThreeEnvironment } from "./three-environment.js";
import { readThreeColor } from "./three-color.js";
import {
  Bone,
  BundleGroup,
  Group,
  LOD,
  MorphWeights,
  Node,
  Scene,
  type Skeleton,
  restoreNodeId,
} from "@fourjs/scene";
import {
  parseThreeMaterial,
  type ThreeMaterialAsset,
  type ThreeMaterialImportOptions,
} from "./three-material.js";

import { PrimitiveBudget } from "./three-primitive-surface.js";
import { ThreeSpriteMaterial } from "./three-sprite-material.js";
import { importThreeBatch, rememberThreeBatch } from "./three-batch.js";
import { threeLineDashes } from "./three-line-dashes.js";
import {
  type Doc,
  importedNodeAnimations,
  doc,
  records,
  id,
  unique,
  byId,
  finite,
  vector,
} from "./three-object-data.js";
import {
  ThreeObjectRigs,
  instantiateThreeInstances,
} from "./three-object-rigs.js";
import {
  parseThreeTextureResources,
  type ThreeTextureImportOptions,
  type ThreeTextureResources,
} from "./three-texture.js";

/** Image, texture and material resolution options used while importing a Three Object hierarchy. */
export type ThreeObjectImportOptions = ThreeMaterialImportOptions &
  ThreeTextureImportOptions & {
    /** Application readers for custom geometry types. Built-in types keep their standard readers. */
    readonly geometryReaders?: ReadonlyMap<string, ThreeGeometryReader>;
  };

/** Resource ownership and UUID lookups for an imported Three Object JSON hierarchy. */
export interface ThreeObjectAsset {
  readonly root: Node;
  readonly nodes: ReadonlyMap<string, Node>;
  readonly geometries: ReadonlyMap<string, ThreeGeometryAsset>;
  readonly textureResources: ThreeTextureResources;
  readonly materials: ReadonlyMap<string, ThreeMaterialAsset>;
  readonly animations: ReadonlyMap<string, ThreeAnimationClip>;
  readonly skeletons: ReadonlyMap<string, Skeleton>;
  readonly nodeAnimations: ReadonlyMap<Node, readonly ThreeAnimationClip[]>;
  /** Binds tracks relative to any node, including UUID selectors and named morph slots. */
  animationTarget(root?: Node): SceneAnimationTarget;
  /** Detaches the root and releases owned meshes, geometry and materials once. Embedded textures are released with the scene. Caller-resolved textures stay with their owner. */
  dispose(): void;
}
function setTransform(node: Node, data: Doc) {
  const t = node.transform;
  if (data.up !== undefined) {
    const [x, y, z] = vector(data.up, 3);
    if (x !== 0 || y !== 1 || z !== 0) node.up.set(x, y, z);
  }
  if (data.pivot !== undefined) t.pivot.fromArray(vector(data.pivot, 3));
  if (data.matrix !== undefined) {
    const matrix = new Matrix4().fromArray(vector(data.matrix, 16));
    if (data.matrixAutoUpdate === false) {
      t.matrixAutoUpdate = false;
      t.setLocalMatrix(matrix);
      return;
    }
    matrix.decompose(t.position, t.rotation, t.scale, true);
    if (data.pivot !== undefined)
      t.position.copy(t.pivot).applyMatrix4(matrix).sub(t.pivot);
  } else {
    if (data.position !== undefined)
      t.position.fromArray(vector(data.position, 3));
    if (data.rotation !== undefined)
      setAnimationEulerRotation(node, parseThreeEuler(data.rotation));
    if (data.quaternion !== undefined) {
      const q = vector(data.quaternion, 4);
      t.rotation.set(q[0], q[1], q[2], q[3]);
    }
    if (data.scale !== undefined) t.scale.fromArray(vector(data.scale, 3));
  }
}

/** Parses Three.js Object3D.toJSON() scenes with groups and explicit BufferGeometry meshes. */
export function parseThreeObject(
  input: unknown,
  options: ThreeObjectImportOptions = {},
): ThreeObjectAsset {
  const source = doc(input),
    nodes = new Map<string, Node>(),
    rigs = new ThreeObjectRigs(),
    materialDocs = new Map<ThreeMaterialAsset["material"], Doc>(),
    tintMaterials = new Map<string, ReturnType<typeof meshMaterial>>(),
    geometries = new Map<string, ThreeGeometryAsset>(),
    materials = new Map<string, ThreeMaterialAsset>(),
    animations = new Map<string, ThreeAnimationClip>(),
    nodeAnimations = new Map<Node, readonly ThreeAnimationClip[]>(),
    lodLevels = new Map<LOD, unknown[]>();
  const meshes: { dispose(): void }[] = [];
  function meshMaterial(key: unknown) {
    return surfaceMaterial(byId(materials, key));
  }
  function surfaceMaterial({ material }: ThreeMaterialAsset) {
    if (material instanceof ThreeSpriteMaterial)
      throw new RangeError("Expected a Three mesh or line material.");
    return material;
  }
  const views = new Map<BufferGeometry, Map<string, BufferGeometry>>();
  function primitiveView(
    source: BufferGeometry,
    type: string,
    start: number,
    count: number,
    dash?: ThreeMaterialAsset["lineDash"],
  ) {
    const points = type === "Points";
    if (
      points &&
      source.mode === "points" &&
      start === 0 &&
      count === (source.indices?.length ?? source.vertexCount)
    )
      return source;
    let cache = views.get(source);
    if (!cache) {
      cache = new Map();
      views.set(source, cache);
    }
    const key =
        type + "/" + start + "/" + count + "/" + (dash?.join("/") ?? ""),
      existing = cache.get(key);
    if (existing) return existing;
    const length = type === "LineSegments" ? count - (count % 2) : count;
    const Index = source.vertexCount <= 65536 ? Uint16Array : Uint32Array;
    const input =
      source.indices?.subarray(start, start + length) ??
      new Index(length).map((_, i) => i + start);
    const indices =
      type === "Line" || type === "LineLoop"
        ? expandDrawIndices(
            type === "Line" ? "line-strip" : "line-loop",
            source.vertexCount,
            input,
          )
        : input;
    const view =
      (dash && threeLineDashes(source, indices, dash)) ??
      new BufferGeometry({
        mode: points ? "points" : "lines",
        positions: source.positions,
        colors: source.colors,
        uvs: source.uvs,
        uvs1: source.uvs1,
        indices,
      });
    threePrimitiveSources.set(view, {
      geometry: source,
      kind: points
        ? "points"
        : type === "Line"
          ? "line-strip"
          : type === "LineLoop"
            ? "line-loop"
            : "line-segments",
      start,
      count,
    });
    cache.set(key, view);
    return view;
  }
  const batchTextures = new Set<unknown>(),
    emptyBatches = new Set<unknown>();
  const triangleSources = new Set<unknown>(),
    primitiveSources = new Set<unknown>(),
    pending = [source.object];
  // Point and line draws carry the same morph pose a surface mesh does, so an
  // authored `morphTargetInfluences`/`morphTargetDictionary` survives reload.
  function morphCount(geometry: BufferGeometry) {
    return Math.max(
      geometry.positions1 ? 1 + (geometry.extraMorphTargets?.length ?? 0) : 0,
      geometry.morphColors?.names.length ?? 0,
    );
  }
  function attachMorphWeights(draw: Node, data: Doc, geometry: BufferGeometry) {
    const count = morphCount(geometry);
    if (!count) return;
    const weights =
      data.morphTargetInfluences === undefined
        ? new Float32Array(count)
        : Float32Array.from(vector(data.morphTargetInfluences, count));
    draw.addComponent(
      readThreeMorphWeights(weights, data.morphTargetDictionary, geometry),
    );
  }
  while (pending.length) {
    const node = doc(pending.pop());
    if (node.type === "BatchedMesh") {
      primitiveSources.add(node.geometry);
      if (node.geometryInitialized === false) emptyBatches.add(node.geometry);
      for (const name of [
        "matricesTexture",
        "indirectTexture",
        "colorsTexture",
      ])
        if (node[name] !== undefined) batchTextures.add(doc(node[name]).uuid);
    } else if (
      node.type === "Mesh" ||
      node.type === "SkinnedMesh" ||
      node.type === "InstancedMesh"
    )
      triangleSources.add(node.geometry);
    else if (
      ["Points", "PointCloud", "Line", "LineSegments", "LineLoop"].includes(
        String(node.type),
      )
    )
      primitiveSources.add(node.geometry);
    for (const child of records(node.children)) pending.push(child);
  }
  const textureResources = parseThreeTextureResources(
    batchTextures.size
      ? {
          ...source,
          textures: records(source.textures).filter(
            (v) => !batchTextures.has(doc(v).uuid),
          ),
        }
      : source,
    options,
  );
  const panoramaCubes = new Map<Texture, Texture>();
  let root: Node | undefined,
    disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (root?.parent) root.parent.remove(root);
    for (const mesh of meshes) mesh.dispose();
    for (const cache of views.values())
      for (const view of cache.values()) view.dispose();
    for (const asset of geometries.values()) asset.geometry.dispose();
    for (const asset of materials.values()) asset.material.dispose();
    for (const material of tintMaterials.values()) material.dispose();
    for (const cube of panoramaCubes.values()) cube.dispose();
    panoramaCubes.clear();
    textureResources.dispose();
  }
  try {
    const shapeDefinitions = new Map<string, Doc>();
    for (const data of records(source.shapes)) {
      const shape = doc(data),
        key = id(shape.uuid);
      unique(shapeDefinitions, key);
      shapeDefinitions.set(key, shape);
    }
    const primitiveBudget = new PrimitiveBudget();
    for (const value of records(source.geometries)) {
      const geometryRecord = doc(value),
        key = id(geometryRecord.uuid);
      unique(geometries, key);
      if (emptyBatches.has(key)) {
        geometries.set(key, {
          geometry: new BufferGeometry({ positions: new Float32Array(0) }),
          name:
            typeof geometryRecord.name === "string" ? geometryRecord.name : "",
          uuid: key,
          userData: doc(geometryRecord.userData ?? {}),
        });
        continue;
      }
      const asset = parseObjectGeometry(
        geometryRecord,
        shapeDefinitions,
        primitiveSources.has(key) && !triangleSources.has(key)
          ? "points"
          : "triangles",
        options.geometryReaders,
      );
      geometries.set(key, asset);
      // Explicit vertex data is as large as its file. Generated data is not.
      if (geometryRecord.type !== "BufferGeometry")
        primitiveBudget.take(asset.geometry.vertexCount);
      readThreeGeometryMorphNames(asset.geometry, geometryRecord.data);
    }
    const shaderUniforms = new Map<string, Float32Array>();
    const materialOptions = {
      ...options,
      resolveTexture: textureResources.resolveTexture,
      imageDefinitions: textureResources.images,
      nodeDefinitions:
        source.nodes === undefined
          ? options.nodeDefinitions
          : indexThreeShaderNodes(records(source.nodes)),
      textureDefinitions:
        source.textures === undefined
          ? options.textureDefinitions
          : records(source.textures),
    };
    for (const value of records(source.materials)) {
      const key = id(doc(value).uuid);
      unique(materials, key);
      const asset = parseThreeMaterial(value, materialOptions);
      materials.set(key, asset);
      if (asset.nodeUniforms && asset.material instanceof NodeMaterial) {
        for (const [uuid, name] of asset.nodeUniforms) {
          const shared = shaderUniforms.get(uuid);
          if (shared) asset.material.bindUniformStorage(name, shared);
          else shaderUniforms.set(uuid, asset.material.getUniform(name));
        }
      }
      materialDocs.set(asset.material, doc(value));
    }
    for (const value of records(source.animations)) {
      const key = id(doc(value).uuid);
      unique(animations, key);
      animations.set(key, parseThreeAnimationClip(value));
    }
    const todo: { value: unknown; parent?: Node; depth: number }[] = [
      { value: source.object, depth: 1 },
    ];
    while (todo.length) {
      const { value, parent, depth } = todo.pop()!,
        d = doc(value),
        key = id(d.uuid);
      if (depth > MAXIMUM_HIERARCHY_DEPTH)
        throw new RangeError(
          "Three Object hierarchy is deeper than " +
            MAXIMUM_HIERARCHY_DEPTH +
            " levels.",
        );
      unique(nodes, key);
      let node: Node;
      switch (d.type) {
        case "Scene":
          node = new Scene();
          bindThreeEnvironment(node, d, textureResources, panoramaCubes);
          if (d.fog != null) {
            const fog = doc(d.fog);
            const color = readThreeColor(fog.color, "fog.color");
            if (fog.type === "Fog")
              setSceneFog(node, {
                ...(typeof fog.name === "string" ? { name: fog.name } : {}),
                kind: "linear",
                color,
                near: finite(fog.near),
                far: finite(fog.far),
              });
            else if (fog.type === "FogExp2")
              setSceneFog(node, {
                ...(typeof fog.name === "string" ? { name: fog.name } : {}),
                kind: "exp2",
                color,
                density: finite(fog.density),
              });
            else
              throw new RangeError(
                "Unsupported Three fog type: " + String(fog.type),
              );
          }
          break;
        case "BundleGroup": {
          const group = new BundleGroup();
          if (d.static !== undefined && typeof d.static !== "boolean")
            throw new RangeError("Invalid Three BundleGroup static flag.");
          group.static = d.static !== false;
          node = group;
          break;
        }
        case "Object3D":
        case "Group":
          node = new Group();
          break;
        case "Sprite": {
          const material = byId(materials, d.material).material;
          if (!(material instanceof ThreeSpriteMaterial))
            throw new RangeError("Expected Three SpriteMaterial.");
          const [x, y] = vector(d.center ?? [0.5, 0.5], 2);
          const sprite = new CameraFacingSprite(material, {
            width: 1,
            height: 1,
            anchor: { x, y },
            screenRotation: material.rotation,
            uvMatrix: material.uvMatrix,
            sizeAttenuation: material.sizeAttenuation,
            renderOrder: finite(d.renderOrder ?? 0),
            castShadow: d.castShadow === true,
            receiveShadow: d.receiveShadow === true,
          });
          meshes.push(sprite);
          node = sprite;
          break;
        }
        case "BatchedMesh": {
          const batch = importThreeBatch(
            d,
            byId(geometries, d.geometry).geometry,
            meshMaterial(d.material),
            textureResources.images,
            {
              renderOrder: finite(d.renderOrder ?? 0),
              castShadow: d.castShadow === true,
              receiveShadow: d.receiveShadow === true,
              frustumCulled: d.frustumCulled !== false,
            },
          );
          rememberThreeBatch(batch, d);
          node = batch;
          meshes.push(batch);
          break;
        }
        case "PointCloud":
        case "Points":
        case "Line":
        case "LineLoop":
        case "LineSegments": {
          const type = d.type === "PointCloud" ? "Points" : d.type,
            { geometry } = byId(geometries, d.geometry),
            total = geometry.indices?.length ?? geometry.vertexCount;
          const options = {
            renderOrder: finite(d.renderOrder ?? 0),
            frustumCulled: d.frustumCulled !== false,
            castShadow: d.castShadow === true,
            receiveShadow: d.receiveShadow === true,
          };
          const create = (key: unknown, start: number, count: number) => {
            const material = meshMaterial(key),
              { lineDash } = byId(materials, key),
              view = primitiveView(geometry, type, start, count, lineDash);
            // A dash subdivision bakes the pattern into the view, so the record
            // needs the authored values back to write the LineDashedMaterial
            // r187 saved. The view's own material is the parsed line material.
            if (lineDash) threeLineDashPatterns.set(material, lineDash);
            let draw: PointCloud | Mesh<ReturnType<typeof meshMaterial>>;
            if (type === "Points") {
              if (!(material instanceof PointMaterial))
                throw new RangeError("Expected Three PointsMaterial.");
              draw = new PointCloud(view, material, options);
            } else draw = new Mesh(view, material, options);
            // The view is a derived stream without morph data; the authored
            // geometry is what carries the pose count and dictionary.
            attachMorphWeights(draw, d, geometry);
            draw.layers = finite(d.layers ?? 1) >>> 0;
            meshes.push(draw);
            return draw;
          };
          if (Array.isArray(d.material)) {
            node = new Group();
            for (const group of geometry.groups) {
              const key: unknown = d.material[group.materialIndex];
              if (key !== undefined && group.start < total)
                node.add(
                  create(
                    key,
                    group.start,
                    Math.min(total - group.start, group.count),
                  ),
                );
            }
          } else node = create(d.material, 0, total);
          break;
        }
        case "LOD": {
          const lod = new LOD();
          lod.autoUpdate = d.autoUpdate !== false;
          lodLevels.set(lod, records(d.levels));
          node = lod;
          break;
        }
        case "Bone":
          node = new Bone();
          break;
        case "InstancedMesh":
        case "SkinnedMesh":
        case "Mesh": {
          const { geometry } = byId(geometries, d.geometry),
            resolve = meshMaterial;
          const material = Array.isArray(d.material)
            ? d.material.map(resolve)
            : resolve(d.material);
          const settings = {
            renderOrder: finite(d.renderOrder ?? 0),
            castShadow: d.castShadow === true,
            receiveShadow: d.receiveShadow === true,
            frustumCulled: d.frustumCulled !== false,
          };
          if (d.type === "InstancedMesh") {
            node = instantiateThreeInstances(
              d,
              geometry,
              material,
              settings,
              (source, tint) => {
                const k = source.id + "/" + tint.join("/");
                let m = tintMaterials.get(k);
                if (!m) {
                  m = surfaceMaterial(
                    parseThreeMaterial(
                      materialDocs.get(source)!,
                      materialOptions,
                    ),
                  );
                  if ("baseColor" in m) {
                    const [r, g, b, a] = m.baseColor;
                    m.setBaseColor(r * tint[0], g * tint[1], b * tint[2], a);
                  } else if (m.kind === "node") {
                    const rgb = m.getUniform("color");
                    m.setUniform("color", [
                      rgb[0] * tint[0],
                      rgb[1] * tint[1],
                      rgb[2] * tint[2],
                    ]);
                  } else {
                    const [r, g, b, a] = m.color;
                    m.setColor(r * tint[0], g * tint[1], b * tint[2], a);
                  }
                  tintMaterials.set(k, m);
                }
                return m;
              },
              meshes,
            );
            break;
          }
          const mesh = new Mesh(geometry, material, settings);
          if (d.type === "SkinnedMesh" && d.skeleton !== undefined)
            rigs.pending.set(mesh, d);
          meshes.push(mesh);
          node = mesh;
          const count = Math.max(
            geometry.positions1
              ? 1 + (geometry.extraMorphTargets?.length ?? 0)
              : 0,
            geometry.morphColors?.names.length ?? 0,
          );
          if (count) {
            const weights =
              d.morphTargetInfluences === undefined
                ? new Float32Array(count)
                : Float32Array.from(vector(d.morphTargetInfluences, count));
            mesh.addComponent(
              readThreeMorphWeights(weights, d.morphTargetDictionary, geometry),
            );
          }
          break;
        }
        default:
          node = threeObjectOptics(d, nodes, textureResources.resolveTexture);
      }
      // Synthetic containers and Object3D inherit the enclosing order. Three Group starts a new scope even at zero.
      if (node instanceof Group)
        node.groupRenderOrder =
          d.type === "Group" || d.type === "BundleGroup"
            ? finite(d.renderOrder ?? 0)
            : undefined;
      restoreNodeId(node, key);
      nodes.set(key, node);
      if (parent) parent.add(node);
      else root = node;
      node.name = typeof d.name === "string" ? d.name : "";
      node.visible = d.visible !== false;
      node.layers = finite(d.layers ?? 1) >>> 0;
      if (d.userData !== undefined)
        node.metadata = { ...node.metadata, ...doc(d.userData) };
      setTransform(node, d);
      if (d.animations !== undefined) {
        const clips = records(d.animations).map((k) => byId(animations, k));
        nodeAnimations.set(node, clips);
        importedNodeAnimations.set(node, clips);
      }
      const children = records(d.children);
      for (let i = children.length - 1; i >= 0; i--)
        todo.push({ value: children[i], parent: node, depth: depth + 1 });
    }
    for (const [lod, levels] of lodLevels) {
      for (const entry of levels) {
        const level = doc(entry);
        const child = byId(nodes, level.object);
        if (child.parent !== lod)
          throw new RangeError(
            "Three LOD level must reference a direct child.",
          );
        lod.addLevel(
          child,
          finite(level.distance),
          finite(level.hysteresis ?? 0),
        );
        // Three serializes visibility from its last camera update. Native LOD
        // keeps that authorship for selection and re-export.
        if (!lod.autoUpdate && child.visible) lod.initialLevel ??= child;
      }
    }
    const sceneRoot = root!;
    const skeletons = rigs.bind(records(source.skeletons), nodes);
    return {
      root: sceneRoot,
      nodes,
      geometries,
      skeletons,
      textureResources,
      materials,
      animations,
      nodeAnimations,
      animationTarget(subtree = sceneRoot) {
        return new SceneAnimationTarget(subtree, (node, name) => {
          const component = node.getComponent(MorphWeights);
          const names = component && importedMorphIndices.get(component);
          return names && Object.hasOwn(names, name) ? names[name] : undefined;
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Loads a Three Object JSON document through the native asset manager. */
export function createThreeObjectLoader(
  options: ThreeObjectImportOptions = {},
): AssetLoader<ThreeObjectAsset> {
  return {
    name: "three-object",
    async load(response, url) {
      return parseThreeObject(await jsonLoader.load(response, url), options);
    },
  };
}
