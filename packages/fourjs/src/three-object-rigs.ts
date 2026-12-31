import {
  threeInstanceHosts,
  threeInstanceSources,
} from "./three-instance-sources.js";
import type { BufferGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import {
  MAX_SKINNING_JOINTS,
  Mesh,
  type RenderableOptions,
} from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  Node,
  resolveWorldTransform,
  Skeleton,
} from "@fourjs/scene";
import {
  byId,
  doc,
  finite,
  id,
  records,
  unique,
  vector,
  type Doc,
} from "./three-object-data.js";
import type { ThreeMaterialAsset } from "./three-material.js";
import { readThreeMorphWeights } from "./three-morph-weights.js";

type Material = ThreeMaterialAsset["material"];
type Slot = Material | readonly Material[];
type ImportedMesh = Mesh<Slot>;

/** Three-style bind frames shared by native Object JSON imports and compatibility meshes. */
export class BoundSkeleton extends Skeleton {
  readonly bindings = new WeakMap<
    Node,
    { matrix: Matrix4; detached: boolean }
  >();
  readonly #joint = new Matrix4();
  override update(root: Node, worldOf = resolveWorldTransform): void {
    const bind = this.bindings.get(root);
    if (!bind) {
      super.update(root, worldOf);
      return;
    }
    // Native palettes are local to the mesh. Three's detached bind frame is
    // fixed, whereas attached meshes use the inverse of their current world pose.
    super.update(
      root,
      bind.detached ? (n) => (n === root ? bind.matrix : worldOf(n)) : worldOf,
    );
    for (let i = 0; i < this.jointCount; i++) {
      const offset = 16 * i;
      this.#joint.fromArray(this.jointMatrices, offset).multiply(bind.matrix);
      this.jointMatrices.set(this.#joint.elements, offset);
    }
  }
}

/** Returns a Three-authored per-mesh bind frame, when the mesh came from ObjectLoader JSON. */
export function threeSkinBinding(skeleton: Skeleton, mesh: Node) {
  return skeleton instanceof BoundSkeleton
    ? skeleton.bindings.get(mesh)
    : undefined;
}

/** Authored Three skeleton UUIDs, so a reloaded rig keeps the identifier it was saved with. */
const skeletonIds = /* @__PURE__ */ new WeakMap<Skeleton, string>();

/** Returns the Three UUID an imported skeleton was authored with. */
export function threeSkeletonId(skeleton: Skeleton): string | undefined {
  return skeletonIds.get(skeleton);
}

/** Collects deferred mesh links until all joint UUIDs exist in the imported hierarchy. */
export class ThreeObjectRigs {
  readonly pending = new Map<ImportedMesh, Doc>();
  bind(
    definitions: unknown[],
    nodes: Map<string, Node>,
  ): Map<string, Skeleton> {
    const rigs = new Map<string, BoundSkeleton>();
    for (const value of definitions) {
      const d = doc(value),
        key = id(d.uuid);
      unique(rigs, key);
      const bones = records(d.bones).map((k) => {
        const bone = byId(nodes, k);
        if (!(bone instanceof Bone))
          throw new RangeError("Three skeleton joint must refer to a Bone.");
        return bone;
      });
      const inverses = records(d.boneInverses);
      if (inverses.length !== bones.length)
        throw new RangeError(
          "Three skeleton inverse bind count differs from its bones.",
        );
      const packed = new Float32Array(16 * bones.length);
      inverses.forEach((m, i) => packed.set(vector(m, 16), 16 * i));
      const skeleton = new BoundSkeleton(bones, packed);
      skeletonIds.set(skeleton, key);
      rigs.set(key, skeleton);
    }
    const uses = new Map<string, number>();
    for (const d of this.pending.values()) {
      const key = id(d.skeleton);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
    for (const [mesh, d] of this.pending) {
      const rig = byId(rigs, d.skeleton);
      if (
        d.bindMode !== undefined &&
        d.bindMode !== "attached" &&
        d.bindMode !== "detached"
      )
        throw new RangeError("Unknown Three skin bind mode.");
      const matrix = new Matrix4();
      if (d.bindMatrix !== undefined)
        matrix.fromArray(vector(d.bindMatrix, 16));
      const { joints, weights } = mesh.bindGeometry;
      if (!joints || !weights || joints.some((j) => j >= rig.jointCount))
        throw new RangeError(
          "Three skinned mesh requires valid joint indices and weights.",
        );
      rig.bindings.set(mesh, { matrix, detached: d.bindMode === "detached" });
      // A GPU render item borrows one palette. A shared rig can have
      // different bind frames in the same draw list; each mesh needs its own posed geometry.
      if (rig.jointCount > MAX_SKINNING_JOINTS || uses.get(id(d.skeleton))! > 1)
        mesh.skinningMode = "cpu";
      mesh.skeleton = rig;
    }
    return rigs;
  }
}

interface InstanceExport {
  settings: RenderableOptions;
  geometry: BufferGeometry;
  materials: Slot;
  entries: Map<Node, { mesh: ImportedMesh; slots: Slot; tint?: number[] }>;
  /**
   * r187 serializes a mesh-level `morphTargetInfluences` array on an
   * `InstancedMesh`, but per-instance weights live in `morphTexture`, which
   * `Object3D.toJSON` never writes. The record's array is the only morph state
   * that survives, so it is restored as the shared base weight and re-emitted
   * while every instance still agrees.
   */
  morph?: { influences: number[]; dictionary?: Record<string, number> };
  /** r187 writes `instanceColor` only when the mesh allocated it; an all-white table still counts. */
  hasInstanceColor: boolean;
}
const instanceExports = /* @__PURE__ */ new WeakMap<Node, InstanceExport>();

/**
 * Compares a live weight with the serialized one at float32 precision — the
 * only precision a `MorphWeights` component stores — so a reloaded 0.6 does not
 * count as an edit of the authored 0.6.
 */
function sameWeights(
  actual: readonly number[] | Float32Array,
  expected: readonly number[],
) {
  return expected.every((weight, i) => actual[i] === Math.fround(weight));
}

/** Reassembles untouched instance assets and live local poses; edited draws can still export individually. */
export function threeInstanceExport(node: Node) {
  const source = instanceExports.get(node);
  if (!source) return;
  const matrices: number[] = [],
    colors: number[] = [],
    children: Node[] = [];
  let tinted = source.hasInstanceColor;
  for (const child of node.children) {
    const entry = source.entries.get(child);
    if (!entry) {
      children.push(child);
      continue;
    }
    const mesh = entry.mesh;
    if (
      mesh.bindGeometry !== source.geometry ||
      mesh.material !== entry.slots ||
      mesh.castShadow !== source.settings.castShadow ||
      mesh.receiveShadow !== source.settings.receiveShadow ||
      mesh.frustumCulled !== source.settings.frustumCulled ||
      mesh.renderOrder !== source.settings.renderOrder ||
      mesh.name ||
      Object.keys(mesh.metadata).length ||
      !mesh.visible ||
      mesh.layers !== node.layers ||
      mesh.children.length ||
      mesh.skeleton ||
      (mesh.morphTargetWeights &&
        source.morph &&
        !sameWeights(mesh.morphTargetWeights, source.morph.influences))
    )
      return;
    mesh.transform.updateLocalMatrix();
    matrices.push(...mesh.transform.localMatrix.elements);
    colors.push(...(entry.tint ?? [1, 1, 1]));
    if (entry.tint) tinted = true;
  }
  return {
    geometry: source.geometry,
    materials: source.materials,
    children,
    fields: {
      type: "InstancedMesh",
      castShadow: source.settings.castShadow,
      receiveShadow: source.settings.receiveShadow,
      frustumCulled: source.settings.frustumCulled,
      renderOrder: source.settings.renderOrder,
      count: matrices.length / 16,
      instanceMatrix: {
        itemSize: 16,
        type: "Float32Array",
        array: matrices,
        normalized: false,
      },
      ...(source.morph
        ? {
            morphTargetInfluences: [...source.morph.influences],
            ...(source.morph.dictionary
              ? { morphTargetDictionary: { ...source.morph.dictionary } }
              : {}),
          }
        : {}),
      ...(tinted
        ? {
            instanceColor: {
              itemSize: 3,
              type: "Float32Array",
              array: colors,
              normalized: false,
            },
          }
        : {}),
    },
  };
}

/** Restores a native child mesh for each live Three instance, sharing geometry and untinted material slots. */
export function instantiateThreeInstances(
  d: Doc,
  geometry: BufferGeometry,
  materials: Slot,
  settings: RenderableOptions,
  tintMaterial: (source: Material, tint: number[]) => Material,
  owned: { dispose(): void }[],
): Group {
  const count = finite(d.count),
    mat = doc(d.instanceMatrix),
    matrices = records(mat.array);
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > 100_000 ||
    mat.itemSize !== 16 ||
    matrices.length % 16 !== 0 ||
    count > matrices.length / 16
  )
    throw new RangeError("Invalid Three instance count or matrix dimensions.");
  const color =
    d.instanceColor === undefined ? undefined : doc(d.instanceColor);
  const colors = color && records(color.array);
  if (
    color &&
    (color.itemSize !== 3 ||
      !colors ||
      colors.length % 3 !== 0 ||
      colors.length < count * 3)
  )
    throw new RangeError("Invalid Three instance color dimensions.");
  if (
    colors &&
    Array.isArray(materials) &&
    count * materials.length > 1_000_000
  )
    throw new RangeError(
      "Three instance material slots exceed the expansion limit.",
    );
  const host = new Group(),
    local = new Matrix4(),
    layers = finite(d.layers ?? 1) >>> 0;
  // r187's serialized morph state is one mesh-level weight array shared by
  // every instance; `morphTexture` (the per-instance table) is never written.
  const influences =
    d.morphTargetInfluences === undefined
      ? undefined
      : vector(
          d.morphTargetInfluences,
          records(d.morphTargetInfluences).length,
        );
  const dictionary =
    d.morphTargetDictionary === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(doc(d.morphTargetDictionary)).map(([name, index]) => [
            name,
            finite(index),
          ]),
        );
  // Every instance receives its own copy of the mesh-level weights.
  if (influences && count * influences.length > 16_000_000)
    throw new RangeError(
      "Three instance morph influences exceed the expansion limit.",
    );
  if (influences) {
    const count = Math.max(
      geometry.positions1 ? 1 + (geometry.extraMorphTargets?.length ?? 0) : 0,
      geometry.morphColors?.names.length ?? 0,
    );
    if (count && influences.length !== count)
      throw new RangeError(
        "Three instance morph influences must match the geometry's target count.",
      );
  }
  const entries: InstanceExport["entries"] = new Map();
  for (let i = 0; i < count; i++) {
    const tint = colors?.slice(i * 3, i * 3 + 3).map(finite);
    let slots = materials;
    if (tint && tint.some((v) => v !== 1))
      slots = Array.isArray(materials)
        ? materials.map((m) => tintMaterial(m as Material, tint))
        : tintMaterial(materials as Material, tint);
    const mesh = new Mesh(geometry, slots, settings);
    mesh.layers = layers;
    mesh.transform.matrixAutoUpdate = false;
    local.fromArray(matrices.slice(i * 16, i * 16 + 16).map(finite));
    mesh.transform.setLocalMatrix(local);
    if (influences)
      mesh.addComponent(
        readThreeMorphWeights(
          Float32Array.from(influences),
          dictionary,
          geometry,
        ),
      );
    else if (geometry.positions1)
      mesh.addComponent(
        new MorphWeights(1 + (geometry.extraMorphTargets?.length ?? 0)),
      );
    owned.push(mesh);
    host.add(mesh);
    entries.set(mesh, { mesh, slots, tint });
    threeInstanceSources.set(mesh, { host, index: i });
  }
  instanceExports.set(host, {
    geometry,
    materials,
    entries,
    settings,
    hasInstanceColor: color !== undefined,
    ...(influences
      ? { morph: { influences, ...(dictionary ? { dictionary } : {}) } }
      : {}),
  });
  threeInstanceHosts.add(host);
  return host;
}
