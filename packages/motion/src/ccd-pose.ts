import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import {
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  resolveWorldTransform,
  type Node,
} from "@fourjs/scene";
import {
  constrainCCDRotation,
  type CCDRotationBounds,
} from "./ccd-joint-rotation.js";

/** Describes one movable joint, ordered outward from the effector's parent. */
export interface CCDPoseLink extends CCDRotationBounds {
  readonly joint: Node;
  /** Restricts local rotation to this axis. */
  readonly axis?: Vector3;
  readonly enabled?: boolean;
}

/** Solves an articulated CCD chain and blends its local joint quaternions with the starting pose. */
export function solveCCDPose(
  effector: Node,
  target: Vector3,
  links: readonly CCDPoseLink[],
  options: {
    iterations?: number;
    blend?: number;
    minAngle?: number;
    maxAngle?: number;
  } = {},
): void {
  const {
    iterations = 1,
    blend = 1,
    minAngle = 0,
    maxAngle = Math.PI,
  } = options;
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 1 ||
    !(blend >= 0 && blend <= 1) ||
    !(minAngle >= 0 && minAngle <= maxAngle && maxAngle <= Math.PI) ||
    ![target.x, target.y, target.z].every(Number.isFinite)
  )
    throw new RangeError(
      "Invalid CCD pose target, iteration count, blend or angular range.",
    );
  const active: CCDPoseLink[] = [];
  let child = effector;
  for (const link of links) {
    if (link.enabled === false) break;
    if (
      child.parent !== link.joint ||
      !link.joint.transform.matrixAutoUpdate ||
      link.joint.transformAuthority !== "constraint"
    )
      throw new RangeError(
        "CCD pose links must follow the parent chain and have constraint authority over authored transforms.",
      );
    if (link.axis && !(Math.abs(link.axis.lengthSq() - 1) < 1e-6))
      throw new RangeError("CCD pose hinge axis must have unit length.");
    active.push(link);
    child = link.joint;
  }
  if (!blend) return;
  const original = active.map(({ joint }) => joint.transform.rotation.clone());
  const world = new Matrix4(),
    position = new Vector3(),
    direction = new Vector3(),
    desired = new Vector3(),
    axis = new Vector3(),
    scale = new Vector3();
  const inverse = new Quaternion(),
    delta = new Quaternion();
  beginOwnedTransformWrite();
  try {
    for (let i = 0; i < iterations; i++) {
      let moved = false;
      for (const link of active) {
        resolveWorldTransform(link.joint, world).decompose(
          position,
          inverse,
          scale,
          true,
        );
        inverse.invert();
        direction
          .setFromMatrixPosition(resolveWorldTransform(effector, world))
          .sub(position)
          .applyQuaternion(inverse);
        desired.copy(target).sub(position).applyQuaternion(inverse);
        if (!direction.lengthSq() || !desired.lengthSq()) continue;
        direction.normalize();
        desired.normalize();
        const angle = direction.angleTo(desired);
        if (angle < 1e-5) continue;
        delta.setFromUnitVectors(direction, desired);
        axis.set(delta.x, delta.y, delta.z).normalize();
        const rotation = link.joint.transform.rotation;
        rotation.multiply(
          delta.setFromAxisAngle(
            axis,
            Math.min(maxAngle, Math.max(minAngle, angle)),
          ),
        );
        if (link.axis) {
          const a = link.axis,
            w = Math.min(1, Math.max(-1, rotation.w));
          const sign =
            rotation.x * a.x + rotation.y * a.y + rotation.z * a.z < 0 ? -1 : 1;
          const sine = sign * Math.sqrt(1 - w * w);
          rotation.set(a.x * sine, a.y * sine, a.z * sine, w);
        }
        if (link.min || link.max)
          constrainCCDRotation(rotation, link, rotation);
        moved = true;
      }
      if (!moved) break;
    }
    if (blend < 1)
      active.forEach(({ joint }, i) =>
        joint.transform.rotation.copy(
          original[i].slerp(joint.transform.rotation, blend),
        ),
      );
  } catch (error) {
    active.forEach(({ joint }, i) =>
      joint.transform.rotation.copy(original[i]),
    );
    throw error;
  } finally {
    endOwnedTransformWrite();
  }
}
