import { Matrix4 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

/** Keeps affine transforms that cannot be represented by position, rotation and scale. */
export function applyImportedMatrix(
  object: Object3D,
  matrix: Matrix4,
  tolerance = 1e-10,
): void {
  matrix.decompose(object.position, object.quaternion, object.scale);
  const recomposed = new Matrix4().compose(
    object.position,
    object.quaternion,
    object.scale,
    object.native.transform.pivot,
  );
  const exact = matrix.elements.every(
    (value, index) =>
      Math.abs(value - recomposed.elements[index]) <=
      tolerance * Math.max(1, Math.abs(value)),
  );
  if (object.matrixAutoUpdate && exact) {
    object.updateMatrix();
    return;
  }
  object.matrixAutoUpdate = false;
  object.native.transform.setLocalMatrix(matrix);
  object.matrixWorldNeedsUpdate = true;
}
