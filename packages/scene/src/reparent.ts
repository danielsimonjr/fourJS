import { FourError } from "@fourjs/core";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

function inverseWorld(node: Node): Matrix4 {
  const matrix = resolveWorldTransform(node, new Matrix4());
  if (matrix.determinant() === 0)
    throw new FourError(
      "INVALID_SCENE_GRAPH",
      "Cannot invert a singular world transform.",
    );
  return matrix.invert();
}

/** Converts a point in the node's local coordinates to world coordinates, in place or into out. */
export function localToWorld(
  node: Node,
  point: Vector3,
  out: Vector3 = point,
): Vector3 {
  const world = resolveWorldTransform(node);
  return out.copy(point).applyMatrix4(world);
}

/** Converts a world point into the node's local coordinates. Singular transforms throw before writing out. */
export function worldToLocal(
  node: Node,
  point: Vector3,
  out: Vector3 = point,
): Vector3 {
  const inverse = inverseWorld(node);
  return out.copy(point).applyMatrix4(inverse);
}

/**
 * Moves a node to a parent (or the root) while preserving its world transform.
 * Authored transforms retain their pivot and remain editable. A local transform
 * requiring shear must use matrixAutoUpdate=false before the move.
 * A cycle, singular destination or unrepresentable authored pose leaves the hierarchy intact.
 */
export function reparentPreservingWorld(node: Node, parent: Node | null): void {
  if (node.parent === parent) return;
  for (let ancestor = parent; ancestor; ancestor = ancestor.parent)
    if (ancestor === node)
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "Cannot reparent a node beneath itself.",
      );
  const world = resolveWorldTransform(node);
  const local = new Matrix4();
  if (parent) {
    const parentWorld = resolveWorldTransform(parent);
    if (parentWorld.determinant() === 0)
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "Cannot invert a singular world transform.",
      );
    node.localMatrixFromWorld(parentWorld, world, local);
  } else local.copy(world);
  const t = node.transform;
  if (t.matrixAutoUpdate) {
    // Matrix4.decompose extracts unsigned lengths. Give a reflected basis a
    // right-handed rotation, then return its sign to the X scale.
    const basis = local.clone();
    const reflected = basis.determinantAffine() < 0;
    if (reflected) for (let i = 0; i < 3; i++) basis.elements[i] *= -1;
    const position = new Vector3(),
      rotation = new Quaternion(),
      scale = new Vector3();
    basis.decompose(position, rotation, scale);
    if (reflected) scale.x *= -1;
    // With pivot p, the matrix translation is position + p - linear*p.
    position.copy(t.pivot).applyMatrix4(local).sub(t.pivot);
    basis.compose(position, rotation, scale, t.pivot);
    if (
      !basis.elements.every(
        (v, i) =>
          Math.abs(v - local.elements[i]) <=
          1e-10 * Math.max(1, Math.abs(local.elements[i])),
      )
    )
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "The new local pose requires an explicit matrix. Set matrixAutoUpdate=false before reparenting.",
      );
    node.parent = null;
    t.position.copy(position);
    t.rotation.copy(rotation);
    t.scale.copy(scale);
  } else {
    node.parent = null;
    t.setLocalMatrix(local);
  }
  node.parent = parent;
}
