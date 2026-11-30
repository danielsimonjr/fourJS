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

type Material = ThreeMaterialAsset["material"];
type Slot = Material | readonly Material[];
type ImportedMesh = Mesh<Slot>;

class BoundSkeleton extends Skeleton {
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
      rigs.set(key, new BoundSkeleton(bones, packed));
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
    if (geometry.positions1)
      mesh.addComponent(
        new MorphWeights(1 + (geometry.extraMorphTargets?.length ?? 0)),
      );
    owned.push(mesh);
    host.add(mesh);
    threeInstanceSources.set(mesh, { host, index: i });
  }
  threeInstanceHosts.add(host);
  return host;
}
