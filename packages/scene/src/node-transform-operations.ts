import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

const matrix = new Matrix4();
const vector = new Vector3();
const rotation = new Quaternion();

/** Premultiplies the current local matrix and recovers signed, pivot-aware authored channels. */
export function applyNodeMatrix4<T extends Node>(
  node: T,
  transform: Matrix4,
): T {
  const t = node.transform;
  t.updateLocalMatrix();
  matrix.multiplyMatrices(transform, t.localMatrix);
  t.setLocalMatrix(matrix);
  matrix.decompose(t.position, t.rotation, t.scale, true);
  t.position.copy(t.pivot).applyMatrix4(matrix).sub(t.pivot);
  return node;
}

/** Rotates around a normalized local axis, or premultiplies around an axis expressed in the parent's frame. */
export function rotateNodeOnAxis<T extends Node>(
  node: T,
  axis: Vector3,
  radians: number,
  frame: "local" | "parent" = "local",
): T {
  rotation.setFromAxisAngle(axis, radians);
  if (frame === "parent") node.rotation.premultiply(rotation);
  else node.rotation.multiply(rotation);
  return node;
}

/** Translates along a normalized local axis using the local orientation, independent of scale. */
export function translateNodeOnAxis<T extends Node>(
  node: T,
  axis: Vector3,
  distance: number,
): T {
  node.position.addScaledVector(
    vector.copy(axis).applyQuaternion(node.rotation),
    distance,
  );
  return node;
}

/** Writes the current world-matrix origin after resolving the ancestor chain. */
export function getNodeWorldPosition(node: Node, out: Vector3): Vector3 {
  return out.setFromMatrixPosition(resolveWorldTransform(node));
}

/** Writes the orientation from the signed decomposition of the current world matrix. */
export function getNodeWorldQuaternion(
  node: Node,
  out: Quaternion,
): Quaternion {
  resolveWorldTransform(node).decompose(vector, out, vector, true);
  return out;
}

/** Writes the world basis lengths, assigning a reflection's negative sign to X. */
export function getNodeWorldScale(node: Node, out: Vector3): Vector3 {
  resolveWorldTransform(node).decompose(vector, rotation, out, true);
  return out;
}

/** Selects manual world mode and supplies the matrix used by descendant transforms. */
export function setNodeWorldMatrix(node: Node, value: Matrix4): void {
  const transform = node.transform;
  transform.matrixWorldAutoUpdate = false;
  transform.worldMatrix.copy(value);
  transform.worldVersion += 1;
  transform.markDirty();
}
