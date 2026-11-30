import type { BufferGeometry } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group, resolveWorldTransforms } from "@fourjs/scene";

/**
 * Expand active column-major instance matrices into individually editable meshes sharing geometry and materials.
 * Standard affine poses expose editable translation, rotation and scale. Sheared or singular poses that cannot
 * round-trip through those components retain their authored local matrix.
 */
export function createMeshesFromInstances(
  geometry: BufferGeometry,
  material: Material | readonly Material[],
  matrices: ArrayLike<number>,
  count = matrices.length / 16,
): Group {
  if (
    !Number.isSafeInteger(matrices.length) ||
    matrices.length < 0 ||
    matrices.length % 16 ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > matrices.length / 16
  )
    throw new RangeError(
      "Instance matrices require sixteen components per record and a valid active count.",
    );
  for (let i = 0; i < count * 16; i++)
    if (!Number.isFinite(matrices[i]))
      throw new RangeError("Instance matrices must contain finite components.");
  const group = new Group(),
    matrix = new Matrix4(),
    recomposed = new Matrix4();
  for (let i = 0; i < count; i++) {
    const mesh = new Mesh(geometry, material);
    matrix.fromArray(matrices, i * 16);
    matrix.decompose(mesh.position, mesh.rotation, mesh.scale, true);
    recomposed.compose(mesh.position, mesh.rotation, mesh.scale);
    if (!recomposed.equalsApprox(matrix, 1e-6)) {
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(matrix);
    }
    group.add(mesh);
  }
  resolveWorldTransforms(group);
  return group;
}
