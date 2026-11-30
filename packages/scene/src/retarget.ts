import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "./node.js";
import type { Skeleton, Bone } from "./skeleton.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** Joint indices refer to the original skeleton arrays, independent of hierarchy order. */
export interface RetargetOptions {
  readonly joints?: readonly (readonly [source: number, target: number])[];
  readonly sourceSpace?: Node;
  readonly targetSpace?: Node;
  /** Target joint whose origin also follows source displacement, usually the hips. */
  readonly translationJoint?: number;
  readonly translationScale?: number;
}
interface JointPair {
  source: Bone;
  target: Bone;
  inverseRest: Quaternion;
  rest: Quaternion;
  desired: Quaternion;
  local: Quaternion;
}
function uniqueNames(rig: Skeleton): Map<string, number> {
  const names = new Map<string, number>();
  rig.bones.forEach((joint, i) => {
    if (joint.name) names.set(joint.name, names.has(joint.name) ? -1 : i);
  });
  return names;
}
function matchNames(source: Skeleton, target: Skeleton): [number, number][] {
  const names = uniqueNames(source),
    pairs: [number, number][] = [];
  for (const [name, to] of uniqueNames(target)) {
    const from = names.get(name);
    if (to >= 0 && from !== undefined && from >= 0) pairs.push([from, to]);
  }
  return pairs;
}

/** Composes authored local orientations up to a rig space or a joint with a known desired orientation. */
function orientation(
  node: Node | null,
  space: Node | undefined,
  out: Quaternion,
  desired?: Map<Node, JointPair>,
): Quaternion {
  out.identity();
  while (node && node !== space) {
    const mapped = desired?.get(node);
    if (mapped) return out.premultiply(mapped.desired).normalize();
    if (!node.transform.matrixAutoUpdate)
      throw new RangeError("Retargeting requires TRS-authored joint chains.");
    out.premultiply(node.transform.rotation);
    node = node.parent;
  }
  if (space && node !== space)
    throw new RangeError("A retarget space must be an ancestor of its joint.");
  return out.normalize();
}

function positionInSpace(
  node: Node,
  space: Node | undefined,
  out: Vector3,
  m: Matrix4,
): Vector3 {
  out.setFromMatrixPosition(resolveWorldTransform(node));
  if (space) {
    resolveWorldTransform(space, m);
    if (m.determinant() === 0)
      throw new RangeError("A retarget reference transform is singular.");
    out.applyMatrix4(m.invert());
  }
  return out;
}

/** Captures rest orientations once and transfers live skeletal motion between rigs.
 * Rest poses may have different joint axes, proportions and unmapped intermediate nodes.
 * Bind with both rigs in their intended rest poses, then call update after sampling source animation.
 */
export class SkeletonRetarget {
  readonly #pairs: JointPair[] = [];
  readonly #mapped = new Map<Node, JointPair>();
  readonly #sourceSpace?: Node;
  readonly #targetSpace?: Node;
  readonly #translation?: JointPair;
  readonly #scale: number;
  readonly #sourceOrigin = new Vector3();
  readonly #targetOrigin = new Vector3();
  readonly #point = new Vector3();
  readonly #current = new Vector3();
  readonly #matrix = new Matrix4();
  constructor(
    source: Skeleton,
    target: Skeleton,
    options: RetargetOptions = {},
  ) {
    this.#sourceSpace = options.sourceSpace;
    this.#targetSpace = options.targetSpace;
    this.#scale = options.translationScale ?? 1;
    if (!Number.isFinite(this.#scale))
      throw new RangeError("Translation scale must be finite.");
    for (const [from, to] of options.joints ?? matchNames(source, target)) {
      const a = source.bones[from],
        b = target.bones[to];
      if (
        !a ||
        !b ||
        b === this.#targetSpace ||
        a === this.#sourceSpace ||
        this.#mapped.has(b)
      )
        throw new RangeError(
          "Expected distinct mapped target joints and valid source and target indices.",
        );
      const pair = {
        source: a,
        target: b,
        inverseRest: orientation(
          a,
          this.#sourceSpace,
          new Quaternion(),
        ).invert(),
        rest: orientation(b, this.#targetSpace, new Quaternion()),
        desired: new Quaternion(),
        local: new Quaternion(),
      };
      this.#pairs.push(pair);
      this.#mapped.set(b, pair);
      if (to === options.translationJoint) this.#translation = pair;
    }
    if (!this.#pairs.length)
      throw new RangeError(
        "No corresponding joints. Supply explicit source and target index pairs.",
      );
    if (options.translationJoint !== undefined) {
      if (!this.#translation)
        throw new RangeError("The translation joint must be mapped.");
      positionInSpace(
        this.#translation.source,
        this.#sourceSpace,
        this.#sourceOrigin,
        this.#matrix,
      );
      positionInSpace(
        this.#translation.target,
        this.#targetSpace,
        this.#targetOrigin,
        this.#matrix,
      );
    }
  }

  /** Target joints in the same order as the resolved mapping. */
  get targetJoints(): readonly Bone[] {
    return this.#pairs.map((pair) => pair.target);
  }

  /** Applies source rest-relative angular motion and optional scaled root displacement to the target. */
  update(): void {
    for (const p of this.#pairs) {
      if (!p.target.transform.matrixAutoUpdate)
        throw new RangeError("A mapped target needs writable TRS channels.");
      orientation(p.source, this.#sourceSpace, p.desired)
        .multiply(p.inverseRest)
        .multiply(p.rest)
        .normalize();
    }
    // Parent solutions are known before any local channel is written, even for unordered rigs.
    for (const p of this.#pairs)
      orientation(p.target.parent, this.#targetSpace, p.local, this.#mapped)
        .invert()
        .multiply(p.desired)
        .normalize();
    const move = this.#translation;
    if (move) {
      positionInSpace(move.source, this.#sourceSpace, this.#point, this.#matrix)
        .sub(this.#sourceOrigin)
        .scale(this.#scale)
        .add(this.#targetOrigin);
      if (this.#targetSpace)
        this.#point.applyMatrix4(resolveWorldTransform(this.#targetSpace));
      if (
        move.target.parent &&
        resolveWorldTransform(move.target.parent).determinant() === 0
      )
        throw new RangeError("The translation joint parent is singular.");
    }
    for (const p of this.#pairs) p.target.transform.rotation.copy(p.local);
    if (move) {
      this.#current.setFromMatrixPosition(resolveWorldTransform(move.target));
      this.#point.sub(this.#current);
      if (move.target.parent)
        this.#point.transformDirection(
          resolveWorldTransform(move.target.parent, this.#matrix).invert(),
        );
      move.target.transform.position.add(this.#point);
    }
  }
}
