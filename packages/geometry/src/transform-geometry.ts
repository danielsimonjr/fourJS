import { transformTangent } from "./transform-tangent.js";
import { Matrix3, Matrix4, Vector3 } from "@fourjs/math";
import type { BufferGeometry } from "./buffer-geometry.js";

/** Returns an independent mesh with an affine transform baked into base and absolute morph positions and normals. */
export function transformGeometry(
  source: BufferGeometry,
  matrix: Matrix4,
): BufferGeometry {
  const m = matrix.elements;
  if (
    !m.every(Number.isFinite) ||
    m[3] !== 0 ||
    m[7] !== 0 ||
    m[11] !== 0 ||
    m[15] !== 1
  )
    throw new RangeError("Geometry baking requires a finite affine matrix.");
  const hasNormals =
    source.normals ||
    source.normals1 ||
    source.extraMorphTargets?.some((t) => t.normals);
  const normalMatrix = hasNormals
    ? new Matrix3().getNormalMatrix(matrix)
    : undefined;
  const singular = hasNormals && matrix.determinant() === 0;
  const vector = new Vector3();
  function bake(stream: Float32Array | undefined, normal: boolean): void {
    if (!stream) return;
    if (normal && singular) {
      stream.fill(0);
      return;
    }
    for (let i = 0; i < stream.length; i += 3) {
      vector.set(stream[i], stream[i + 1], stream[i + 2]);
      if (normal && normalMatrix) vector.applyNormalMatrix(normalMatrix);
      else vector.applyMatrix4(matrix);
      vector.toArray(stream, i);
      if (
        !Number.isFinite(stream[i]) ||
        !Number.isFinite(stream[i + 1]) ||
        !Number.isFinite(stream[i + 2])
      )
        throw new RangeError(
          "Transformed coordinates exceed finite Float32 storage.",
        );
    }
  }
  const output = source.clone();
  try {
    bake(output.positions, false);
    bake(output.normals, true);
    if (output.tangents)
      for (let v = 0; v < output.vertexCount; v++)
        transformTangent(
          output.tangents,
          output.tangents,
          v,
          m,
          output.normals,
        );
    bake(output.positions1, false);
    bake(output.normals1, true);
    for (const target of output.extraMorphTargets ?? []) {
      bake(target.positions, false);
      bake(target.normals, true);
    }
    output.markDirty();
    return output;
  } catch (error) {
    output.dispose();
    throw error;
  }
}

/** Centers base vertices around their axis-aligned bounds and applies the same offset to each morph pose. */
export function centerGeometry(source: BufferGeometry): BufferGeometry {
  if (!source.vertexCount) return source.clone();
  const { x, y, z } = source.bounds.center;
  return transformGeometry(source, new Matrix4().makeTranslation(-x, -y, -z));
}
