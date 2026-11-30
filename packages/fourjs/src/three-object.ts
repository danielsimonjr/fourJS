import {
  parseThreeAnimationClip,
  SceneAnimationTarget,
  type ThreeAnimationClip,
} from "@fourjs/animation";
import { jsonLoader, type AssetLoader } from "@fourjs/assets";
import {
  parseThreeBufferGeometry,
  type ThreeGeometryAsset,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  Bone,
  Group,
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

import {
  type Doc,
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
/** Resource ownership and UUID lookups for an imported Three Object JSON hierarchy. */
export interface ThreeObjectAsset {
  readonly root: Node;
  readonly nodes: ReadonlyMap<string, Node>;
  readonly geometries: ReadonlyMap<string, ThreeGeometryAsset>;
  readonly materials: ReadonlyMap<string, ThreeMaterialAsset>;
  readonly animations: ReadonlyMap<string, ThreeAnimationClip>;
  readonly skeletons: ReadonlyMap<string, Skeleton>;
  readonly nodeAnimations: ReadonlyMap<Node, readonly ThreeAnimationClip[]>;
  /** Binds tracks relative to any node, including UUID selectors and named morph slots. */
  animationTarget(root?: Node): SceneAnimationTarget;
  /** Detaches the root and releases owned meshes, geometry and materials once. Resolved textures belong to the caller. */
  dispose(): void;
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
  options: ThreeMaterialImportOptions = {},
): ThreeObjectAsset {
  const source = doc(input),
    nodes = new Map<string, Node>(),
    rigs = new ThreeObjectRigs(),
    materialDocs = new Map<ThreeMaterialAsset["material"], Doc>(),
    tintMaterials = new Map<string, ThreeMaterialAsset["material"]>(),
    geometries = new Map<string, ThreeGeometryAsset>(),
    materials = new Map<string, ThreeMaterialAsset>(),
    animations = new Map<string, ThreeAnimationClip>(),
    nodeAnimations = new Map<Node, readonly ThreeAnimationClip[]>(),
    morphNames = new Map<Node, Doc>();
  const meshes: Mesh<
    ThreeMaterialAsset["material"] | readonly ThreeMaterialAsset["material"][]
  >[] = [];
  let root: Node | undefined,
    disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (root?.parent) root.parent.remove(root);
    for (const mesh of meshes) mesh.dispose();
    for (const asset of geometries.values()) asset.geometry.dispose();
    for (const asset of materials.values()) asset.material.dispose();
    for (const material of tintMaterials.values()) material.dispose();
  }
  try {
    for (const value of records(source.geometries)) {
      const key = id(doc(value).uuid);
      unique(geometries, key);
      geometries.set(key, parseThreeBufferGeometry(value));
    }
    const materialOptions = {
      ...options,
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
      materialDocs.set(asset.material, doc(value));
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
        case "Bone":
          node = new Bone();
          break;
        case "InstancedMesh":
        case "SkinnedMesh":
        case "Mesh": {
          const { geometry } = byId(geometries, d.geometry),
            resolve = (k: unknown) => byId(materials, k).material;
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
                  m = parseThreeMaterial(
                    materialDocs.get(source)!,
                    materialOptions,
                  ).material;
                  if ("baseColor" in m) {
                    const [r, g, b, a] = m.baseColor;
                    m.setBaseColor(r * tint[0], g * tint[1], b * tint[2], a);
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
          throw new RangeError(
            "Unsupported Three Object node: " + String(d.type),
          );
      }
      restoreNodeId(node, key);
      nodes.set(key, node);
      if (parent) parent.add(node);
      else root = node;
      node.name = typeof d.name === "string" ? d.name : "";
      node.visible = d.visible !== false;
      node.layers = finite(d.layers ?? 1) >>> 0;
      if (d.userData !== undefined) node.metadata = { ...doc(d.userData) };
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
    const sceneRoot = root!;
    const skeletons = rigs.bind(records(source.skeletons), nodes);
    return {
      root: sceneRoot,
      nodes,
      geometries,
      skeletons,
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
  options: ThreeMaterialImportOptions = {},
): AssetLoader<ThreeObjectAsset> {
  return {
    name: "three-object",
    async load(response, url) {
      return parseThreeObject(await jsonLoader.load(response, url), options);
    },
  };
}
