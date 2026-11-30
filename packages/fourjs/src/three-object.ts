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
import { parseObjectGeometry } from "./three-primitive.js";
import { Matrix4, Euler, type EulerOrder } from "@fourjs/math";
import { PointMaterial } from "@fourjs/materials";
import { Mesh, PointCloud } from "@fourjs/render";
import {
  Group,
  LOD,
  MorphWeights,
  Node,
  Scene,
  restoreNodeId,
} from "@fourjs/scene";
import {
  parseThreeMaterial,
  type ThreeMaterialAsset,
  type ThreeMaterialImportOptions,
} from "./three-material.js";

import { importThreeBatch } from "./three-batch.js";
import { threeLineDashes } from "./three-line-dashes.js";
import {
  parseThreeTextureResources,
  type ThreeTextureImportOptions,
  type ThreeTextureResources,
} from "./three-texture.js";

/** Image, texture and material resolution options used while importing a Three Object hierarchy. */
export type ThreeObjectImportOptions = ThreeMaterialImportOptions &
  ThreeTextureImportOptions;

type Doc = Readonly<Record<string, unknown>>;
/** Resource ownership and UUID lookups for an imported Three Object JSON hierarchy. */
export interface ThreeObjectAsset {
  readonly root: Node;
  readonly nodes: ReadonlyMap<string, Node>;
  readonly geometries: ReadonlyMap<string, ThreeGeometryAsset>;
  readonly textureResources: ThreeTextureResources;
  readonly materials: ReadonlyMap<string, ThreeMaterialAsset>;
  readonly animations: ReadonlyMap<string, ThreeAnimationClip>;
  readonly nodeAnimations: ReadonlyMap<Node, readonly ThreeAnimationClip[]>;
  /** Binds tracks relative to any node, including UUID selectors and named morph slots. */
  animationTarget(root?: Node): SceneAnimationTarget;
  /** Detaches the root and releases owned meshes, geometry and materials once. Embedded textures are released with the scene. Caller-resolved textures stay with their owner. */
  dispose(): void;
}
function doc(value: unknown): Doc {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected a Three Object JSON record.");
  return value as Doc;
}
function records(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    throw new TypeError("Expected a Three Object JSON array.");
  return value;
}
function id(value: unknown): string {
  if (typeof value !== "string" || !value)
    throw new TypeError("Expected a Three Object UUID.");
  return value;
}
function unique<T>(map: Map<string, T>, key: string) {
  if (map.has(key)) throw new RangeError("Duplicate Three Object UUID: " + key);
}
function byId<T>(map: Map<string, T>, key: unknown): T {
  const name = id(key),
    result = map.get(name);
  if (result === undefined)
    throw new RangeError("Missing Three Object resource: " + name);
  return result;
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError("Invalid Three Object numeric value.");
  return value;
}
function vector(value: unknown, width: number): number[] {
  const array = records(value);
  if (array.length !== width)
    throw new RangeError("Invalid Three Object vector width.");
  return array.map(finite);
}
function setTransform(node: Node, data: Doc) {
  const t = node.transform;
  if (data.pivot !== undefined) t.pivot.fromArray(vector(data.pivot, 3));
  if (data.matrix !== undefined) {
    const matrix = new Matrix4().fromArray(vector(data.matrix, 16));
    if (data.matrixAutoUpdate === false) {
      t.matrixAutoUpdate = false;
      t.setLocalMatrix(matrix);
      return;
    }
    // The native matrix decomposition uses unsigned axis lengths. Three assigns a reflection to X.
    const basis = matrix.clone(),
      mirrored = matrix.determinantAffine() < 0;
    if (mirrored) for (let i = 0; i < 3; i++) basis.elements[i] *= -1;
    basis.decompose(t.position, t.rotation, t.scale);
    if (mirrored) t.scale.set(-t.scale.x, t.scale.y, t.scale.z);
    if (data.pivot !== undefined)
      t.position.copy(t.pivot).applyMatrix4(matrix).sub(t.pivot);
  } else {
    if (data.position !== undefined)
      t.position.fromArray(vector(data.position, 3));
    if (data.rotation !== undefined) {
      const angles = records(data.rotation);
      if (angles.length !== 3 && angles.length !== 4)
        throw new RangeError("Invalid Three Euler rotation width.");
      const order = angles[3] ?? "XYZ";
      if (
        typeof order !== "string" ||
        !/^(XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(order)
      )
        throw new RangeError("Invalid Three Euler rotation order.");
      setAnimationEulerRotation(
        node,
        new Euler(
          finite(angles[0]),
          finite(angles[1]),
          finite(angles[2]),
          order as EulerOrder,
        ),
      );
    }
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
    geometries = new Map<string, ThreeGeometryAsset>(),
    materials = new Map<string, ThreeMaterialAsset>(),
    animations = new Map<string, ThreeAnimationClip>(),
    nodeAnimations = new Map<Node, readonly ThreeAnimationClip[]>(),
    lodLevels = new Map<LOD, unknown[]>(),
    morphNames = new Map<Node, Doc>();
  const meshes: { dispose(): void }[] = [];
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
    cache.set(key, view);
    return view;
  }
  const batchTextures = new Set<unknown>(),
    emptyBatches = new Set<unknown>();
  const triangleSources = new Set<unknown>(),
    primitiveSources = new Set<unknown>(),
    pending = [source.object];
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
    } else if (node.type === "Mesh") triangleSources.add(node.geometry);
    else if (
      ["Points", "Line", "LineSegments", "LineLoop"].includes(String(node.type))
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
      geometries.set(
        key,
        parseObjectGeometry(
          doc(value),
          shapeDefinitions,
          primitiveSources.has(key) && !triangleSources.has(key)
            ? "points"
            : "triangles",
        ),
      );
    }
    const materialOptions = {
      ...options,
      resolveTexture: textureResources.resolveTexture,
      textureDefinitions:
        source.textures === undefined
          ? options.textureDefinitions
          : records(source.textures),
    };
    for (const value of records(source.materials)) {
      const key = id(doc(value).uuid);
      unique(materials, key);
      materials.set(key, parseThreeMaterial(value, materialOptions));
    }
    for (const value of records(source.animations)) {
      const key = id(doc(value).uuid);
      unique(animations, key);
      animations.set(key, parseThreeAnimationClip(value));
    }
    const todo: { value: unknown; parent?: Node }[] = [
      { value: source.object },
    ];
    while (todo.length) {
      const { value, parent } = todo.pop()!,
        d = doc(value),
        key = id(d.uuid);
      unique(nodes, key);
      let node: Node;
      switch (d.type) {
        case "Scene":
          node = new Scene();
          break;
        case "Object3D":
        case "Group":
          node = new Group();
          break;
        case "Points":
        case "Line":
        case "LineLoop":
        case "LineSegments": {
          const type = d.type,
            { geometry } = byId(geometries, d.geometry),
            total = geometry.indices?.length ?? geometry.vertexCount;
          const options = {
            renderOrder: finite(d.renderOrder ?? 0),
            frustumCulled: d.frustumCulled !== false,
            castShadow: d.castShadow === true,
            receiveShadow: d.receiveShadow === true,
          };
          const create = (key: unknown, start: number, count: number) => {
            const { material, lineDash } = byId(materials, key),
              view = primitiveView(geometry, type, start, count, lineDash);
            let draw: PointCloud | Mesh<ThreeMaterialAsset["material"]>;
            if (type === "Points") {
              if (!(material instanceof PointMaterial))
                throw new RangeError("Expected Three PointsMaterial.");
              draw = new PointCloud(view, material, options);
            } else draw = new Mesh(view, material, options);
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
        case "BatchedMesh": {
          const batch = importThreeBatch(
            d,
            byId(geometries, d.geometry).geometry,
            byId(materials, d.material).material,
            textureResources.images,
            {
              renderOrder: finite(d.renderOrder ?? 0),
              castShadow: d.castShadow === true,
              receiveShadow: d.receiveShadow === true,
              frustumCulled: d.frustumCulled !== false,
            },
          );
          node = batch;
          meshes.push(batch);
          break;
        }
        case "Mesh": {
          const { geometry } = byId(geometries, d.geometry),
            resolve = (k: unknown) => byId(materials, k).material;
          const material = Array.isArray(d.material)
            ? d.material.map(resolve)
            : resolve(d.material);
          const mesh = new Mesh(geometry, material, {
            renderOrder: finite(d.renderOrder ?? 0),
            castShadow: d.castShadow === true,
            receiveShadow: d.receiveShadow === true,
            frustumCulled: d.frustumCulled !== false,
          });
          meshes.push(mesh);
          node = mesh;
          const count = geometry.positions1
            ? 1 + (geometry.extraMorphTargets?.length ?? 0)
            : 0;
          if (count) {
            const weights =
              d.morphTargetInfluences === undefined
                ? new Float32Array(count)
                : Float32Array.from(vector(d.morphTargetInfluences, count));
            mesh.addComponent(new MorphWeights(weights));
            if (d.morphTargetDictionary !== undefined)
              morphNames.set(mesh, doc(d.morphTargetDictionary));
          }
          break;
        }
        default:
          node = threeObjectOptics(d, nodes);
      }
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
      if (d.animations !== undefined)
        nodeAnimations.set(
          node,
          records(d.animations).map((k) => byId(animations, k)),
        );
      const children = records(d.children);
      for (let i = children.length - 1; i >= 0; i--)
        todo.push({ value: children[i], parent: node });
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
        // selects per view, so an inactive serialized level must remain drawable.
        if (!lod.autoUpdate && child.visible) lod.initialLevel ??= child;
        if (levels.length > 1) child.visible = true;
      }
    }
    const sceneRoot = root!;
    return {
      root: sceneRoot,
      nodes,
      geometries,
      textureResources,
      materials,
      animations,
      nodeAnimations,
      animationTarget(subtree = sceneRoot) {
        return new SceneAnimationTarget(subtree, (node, name) => {
          const names = morphNames.get(node),
            index =
              names && Object.hasOwn(names, name) ? names[name] : undefined;
          return typeof index === "number" ? index : undefined;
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
