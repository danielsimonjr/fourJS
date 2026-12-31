import { Matrix4, Vector3 } from "@fourjs/math";
import {
  constrainCCDRotation,
  solveCCDPose,
  type CCDPoseLink,
} from "@fourjs/motion";
import {
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  resolveWorldTransform,
  type Node,
} from "@fourjs/scene";
import { MeshBasicMaterial } from "../../basic.js";
import {
  BufferAttribute,
  BufferGeometry,
  SphereGeometry,
} from "../../geometry.js";
import { CompoundHelper, follow } from "../../helper-parts.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { Line } from "../../primitives.js";
import { Bone, SkinnedMesh } from "../../skinning.js";

type Rig = SkinnedMesh<BufferGeometry, MeshSurface>;

/** One bone index, optional local hinge and XYZ Euler stops in radians. */
export interface IKLink {
  index: number;
  enabled?: boolean;
  limitation?: Vector3;
  rotationMin?: Vector3;
  rotationMax?: Vector3;
}

/** One constraint in a mesh's skeleton. The closest parent comes first. */
export interface IK {
  target: number;
  effector: number;
  links: readonly IKLink[];
  iteration?: number;
  minAngle?: number;
  maxAngle?: number;
  blendFactor?: number;
}

// The scene hierarchy is already limited to 512 levels. Recheck chain
// order and total work after edits to public joint arrays or IK settings.
function chains(mesh: Rig, iks: readonly IK[]) {
  if (!(mesh instanceof SkinnedMesh) || !mesh.skeleton)
    throw new TypeError("CCD requires a skinned mesh with a skeleton.");
  if (!Array.isArray(iks) || iks.length > 128)
    throw new RangeError("Expected at most 128 IK chains.");
  const bones = mesh.skeleton.bones;
  function joint(index: number) {
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= bones.length ||
      !(bones[index] instanceof Bone)
    )
      throw new RangeError("IK bone index is outside the skeleton.");
    return bones[index];
  }
  let count = 0,
    steps = 0;
  return iks.map((ik: IK) => {
    const { links, iteration = 1 } = ik;
    if (!Array.isArray(links) || !links.length || (count += links.length) > 512)
      throw new RangeError(
        "Expected nonempty IK chains with at most 512 links in total.",
      );
    if (
      !Number.isSafeInteger(iteration) ||
      iteration < 1 ||
      iteration > 256 ||
      (steps += iteration * links.length) > 32768
    )
      throw new RangeError(
        "Expected 1 to 256 CCD iterations and at most 32,768 steps.",
      );
    const target = joint(ik.target),
      effector = joint(ik.effector);
    let child = effector;
    const ordered = links.map(({ index }: IKLink) => {
      const bone = joint(index);
      if (child.parent !== bone)
        throw new RangeError(
          "IK links must follow the effector's parent chain.",
        );
      child = bone;
      return bone;
    });
    return { ik, target, effector, ordered };
  });
}

/** Solve local joint rotations against world-space targets in the current skeleton. */
export class CCDIKSolver {
  constructor(
    public mesh: Rig,
    public iks: readonly IK[] = [],
  ) {
    chains(mesh, iks);
  }

  /** Solve all chains in order. A chain's own blend factor takes precedence. */
  update(globalBlendFactor = 1): this {
    return this.#apply(this.iks, globalBlendFactor);
  }

  /** Solve a single chain without changing the list used by update(). */
  updateOne(ik: IK, globalBlendFactor = 1): this {
    return this.#apply([ik], globalBlendFactor);
  }

  #apply(iks: readonly IK[], blend: number): this {
    const work = chains(this.mesh, iks);
    const snapshots = new Map<
      Bone,
      {
        rotation: Node["rotation"];
        angles: Bone["rotation"];
        authority: Node["transformAuthority"];
      }
    >();
    const target = new Vector3();
    try {
      for (const { ik, target: goal, effector, ordered } of work) {
        const links: CCDPoseLink[] = [];
        if (
          !effector.native.transform.matrixWorldAutoUpdate ||
          !resolveWorldTransform(effector.native).elements.every(
            Number.isFinite,
          )
        )
          throw new RangeError(
            "IK requires a finite, automatic effector frame.",
          );
        for (const [i, bone] of ordered.entries()) {
          const { enabled, limitation, rotationMin, rotationMax } = ik.links[i];
          if (enabled === false) break;
          const joint = bone.native;
          const authority = joint.transformAuthority;
          if (
            !joint.transform.matrixWorldAutoUpdate ||
            (authority !== "manual" &&
              authority !== "animation" &&
              authority !== "constraint")
          )
            throw new RangeError(
              "IK requires writable joint world transforms.",
            );
          if (!snapshots.has(bone))
            snapshots.set(bone, {
              angles: bone.rotation.clone(),
              rotation: joint.rotation.clone(),
              authority,
            });
          joint.transformAuthority = "constraint";
          const link = {
            joint,
            axis: limitation,
            min: rotationMin,
            max: rotationMax,
          };
          // The native solve skips aligned joints. Validate their stops even
          // when the current pose requires no correction.
          if (rotationMin || rotationMax)
            constrainCCDRotation(joint.rotation, link);
          links.push(link);
        }
        target.setFromMatrixPosition(resolveWorldTransform(goal.native));
        solveCCDPose(effector.native, target, links, {
          iterations: ik.iteration,
          blend: ik.blendFactor ?? blend,
          minAngle: ik.minAngle,
          maxAngle: ik.maxAngle,
        });
        resolveWorldTransform(effector.native);
      }
      return this;
    } catch (error) {
      // A later chain may fail after an earlier one has written shared bones.
      beginOwnedTransformWrite();
      try {
        for (const [bone, { rotation, angles }] of snapshots) {
          // A quaternion write reconstructs canonical Euler angles. Restore
          // authored turns only when needed, so a quaternion-authored pose
          // retains its exact sign and components without a round trip.
          bone.native.rotation.copy(rotation);
          const current = bone.rotation;
          if (
            !Object.is(current.x, angles.x) ||
            !Object.is(current.y, angles.y) ||
            !Object.is(current.z, angles.z) ||
            current.order !== angles.order
          )
            current.copy(angles);
        }
        for (const { effector } of work) resolveWorldTransform(effector.native);
      } finally {
        endOwnedTransformWrite();
      }
      throw error;
    } finally {
      for (const [bone, { authority }] of snapshots)
        bone.native.transformAuthority = authority;
    }
  }

  /** Visualize the current chain layout independently of the solver's lifetime. */
  createHelper(sphereSize = 0.25) {
    return new CCDIKHelper(this.mesh, this.iks, sphereSize);
  }
}

/** A live chain overlay. Markers and line strips are owned by the helper. */
export class CCDIKHelper extends CompoundHelper {
  override type = "CCDIKHelper";
  readonly #groups: { markers: Mesh[]; line: Line }[] = [];
  readonly #inverse = new Matrix4();
  #disposed = false;

  constructor(
    public mesh: Rig,
    public iks: readonly IK[] = [],
    readonly sphereSize = 0.25,
  ) {
    super();
    if (!(
      Math.fround(sphereSize) > 0 && Number.isFinite(Math.fround(sphereSize))
    ))
      throw new RangeError("Expected a positive finite IK marker radius.");
    const options = { transparent: true, depthTest: false, depthWrite: false };
    try {
      for (const { ordered } of chains(mesh, iks)) {
        const markers = Array.from({ length: ordered.length + 2 }, (_, i) =>
          this.own(
            new Mesh(
              new SphereGeometry(sphereSize, 8, 6),
              new MeshBasicMaterial({
                ...options,
                opacity: 0.55,
                color: i === 0 ? 0x00ff00 : i === 1 ? 0xff0000 : 0x3366ff,
              }),
            ),
          ),
        );
        const positions = new BufferAttribute(
          new Float32Array(markers.length * 3),
          3,
        );
        const line = this.own(
          new Line(
            new BufferGeometry().setAttribute("position", positions),
            new LineBasicMaterial({ ...options, color: 0xffaa00 }),
          ),
        );
        this.#groups.push({ markers, line });
      }
      this.updateMatrixWorld();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Follow the mesh under any helper parent. Rebuild after changing the chain lengths. */
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ) {
    if (this.#disposed) return;
    const current = chains(this.mesh, this.iks);
    if (
      current.length !== this.#groups.length ||
      current.some(
        ({ ordered }, i) =>
          ordered.length + 2 !== this.#groups[i].markers.length,
      )
    )
      throw new Error("Recreate the IK helper after changing chain lengths.");
    const inverse = resolveWorldTransform(this.mesh.native, this.#inverse);
    const determinant = inverse.determinant();
    if (!Number.isFinite(determinant) || determinant === 0)
      throw new RangeError("IK helper requires an invertible mesh frame.");
    inverse.invert();
    follow(this, this.mesh);
    for (const [i, { target, effector, ordered }] of current.entries()) {
      const { markers, line } = this.#groups[i];
      const positions = line.geometry.getAttribute("position");
      let changed = false;
      for (const [j, bone] of [target, effector, ...ordered].entries()) {
        const p = bone
          .getWorldPosition(markers[j].position)
          .applyMatrix4(inverse);
        if (
          positions.getX(j) !== Math.fround(p.x) ||
          positions.getY(j) !== Math.fround(p.y) ||
          positions.getZ(j) !== Math.fround(p.z)
        ) {
          positions.setXYZ(j, p.x, p.y, p.z);
          changed = true;
        }
      }
      if (changed) {
        positions.needsUpdate = true;
        line.geometry.computeBoundingSphere();
        line.syncResources();
      }
    }
    super.updateWorldMatrix(parents, children, force);
  }
  override clone(recursive = true): this {
    return new CCDIKHelper(this.mesh, this.iks, this.sphereSize).copy(
      this,
      recursive,
    ) as this;
  }
  override dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    super.dispose();
  }
}
