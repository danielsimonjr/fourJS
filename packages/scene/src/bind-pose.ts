import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "./node.js";
import { Skeleton, type Bone } from "./skeleton.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** Checks before using Matrix4.invert, whose singular-matrix contract preserves its input. */
function invertAffine(m: Matrix4): Matrix4 {
  const e = m.elements,
    det = m.determinant();
  if (
    !Number.isFinite(det) ||
    det === 0 ||
    e[3] !== 0 ||
    e[7] !== 0 ||
    e[11] !== 0 ||
    e[15] !== 1
  )
    throw new RangeError(
      "A skeletal bind pose requires invertible affine transforms.",
    );
  return m.invert();
}

/** Captures the current joint poses relative to a skin root as a new independent inverse-bind palette. */
export function captureSkeletonBindPose(
  bones: readonly Bone[],
  skinRoot: Node,
): Skeleton {
  const root = resolveWorldTransform(skinRoot);
  invertAffine(root.clone());
  const binds = new Float32Array(bones.length * 16);
  for (const [i, bone] of bones.entries()) {
    const inverse = invertAffine(resolveWorldTransform(bone).clone()).multiply(
      root,
    );
    binds.set(inverse.elements, i * 16);
    // The palette is float32. Reject a bind that becomes singular on storage.
    invertAffine(inverse.fromArray(binds, i * 16));
  }
  return new Skeleton(bones, binds);
}

/** Restores joint transforms from inverse-bind matrices relative to the current skin root.
 * TRS joints retain animated channels and pivots. A sheared local pose uses the native
 * manual matrix mode. Invalid binds are rejected before any joint is modified.
 */
export function restoreSkeletonBindPose(rig: Skeleton, skinRoot: Node): void {
  const root = resolveWorldTransform(skinRoot).clone();
  invertAffine(root.clone());
  const desired = new Map<Node, Matrix4>();
  for (const [i, bone] of rig.bones.entries()) {
    const bind = new Matrix4().fromArray(rig.inverseBindMatrices, 16 * i);
    desired.set(bone, root.clone().multiply(invertAffine(bind)));
  }
  // Intermediate groups remain in their authored local pose as their ancestors move.
  const identity = new Matrix4();
  function parentWorld(node: Node | null): Matrix4 {
    if (!node) return identity;
    const known = desired.get(node);
    if (known) return known;
    const chain: Node[] = [];
    let ancestor: Node | null = node;
    while (ancestor && !desired.has(ancestor)) {
      chain.push(ancestor);
      ancestor = ancestor.parent;
    }
    let world = ancestor ? desired.get(ancestor)! : identity;
    for (let i = chain.length - 1; i >= 0; i--) {
      const element = chain[i];
      element.transform.updateLocalMatrix();
      world = element.parent
        ? element.composeWorldMatrix(
            world,
            element.transform.localMatrix,
            new Matrix4(),
          )
        : element.transform.localMatrix.clone();
      desired.set(element, world);
    }
    return world;
  }
  const resolvedRoot = parentWorld(skinRoot);
  if (!approximatelyEqual(resolvedRoot, root))
    throw new RangeError(
      "Restoring these joints would move the skin root out of its bind frame.",
    );
  const poses = rig.bones.map((bone) => {
    const m = invertAffine(parentWorld(bone.parent).clone()).multiply(
      desired.get(bone)!,
    );
    if (!m.elements.every(Number.isFinite))
      throw new RangeError(
        "Restored joint transform exceeds the numeric range.",
      );
    const transform = bone.transform;
    const pos = new Vector3(),
      rot = new Quaternion(),
      scale = new Vector3();
    const positive = m.clone(),
      reflected = m.determinant() < 0;
    if (reflected) for (const i of [0, 1, 2]) positive.elements[i] *= -1;
    positive.decompose(pos, rot, scale);
    if (reflected) scale.x = -scale.x;
    // Transform.compose applies T(position) T(pivot) RS T(-pivot).
    pos.copy(transform.pivot).applyMatrix4(m).sub(transform.pivot);
    const trs = new Matrix4().compose(pos, rot, scale, transform.pivot);
    return {
      transform,
      m,
      pos,
      rot,
      scale,
      manual: !transform.matrixAutoUpdate || !approximatelyEqual(m, trs),
    };
  });
  for (const { transform, m, pos, rot, scale, manual } of poses) {
    if (manual) {
      transform.matrixAutoUpdate = false;
      transform.setLocalMatrix(m);
    } else {
      transform.position.copy(pos);
      transform.rotation.copy(rot);
      transform.scale.copy(scale);
    }
  }
  rig.update(skinRoot);
}
function approximatelyEqual(a: Matrix4, b: Matrix4): boolean {
  return a.elements.every(
    (v, i) =>
      Math.abs(v - b.elements[i]) <=
      1e-6 * Math.max(1, Math.abs(v), Math.abs(b.elements[i])),
  );
}
