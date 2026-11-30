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
  const restNormal = new Vector3();
  function bake(
    stream: Float32Array | undefined,
    normal: boolean,
    rest?: Float32Array,
  ): void {
    if (!stream) return;
    if (normal && singular) {
      stream.fill(0);
      return;
    }
    for (let i = 0; i < stream.length; i += 3) {
      vector.set(stream[i], stream[i + 1], stream[i + 2]);
      if (normal && normalMatrix && rest) {
        // One scale per vertex preserves weighted sums across absolute poses.
        const length = restNormal
          .fromArray(rest, i)
          .applyMatrix3(normalMatrix)
          .length();
        vector.applyMatrix3(normalMatrix).scale(1 / (length || 1));
      } else if (normal && normalMatrix) vector.applyNormalMatrix(normalMatrix);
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
  // Scale every absolute tangent pose by its transformed rest length so
  // blending commutes with a nonuniform affine transform at partial weights.
  function bakeTangent(stream: Float32Array | undefined): void {
    if (!stream) return;
    const base = source.tangents!;
    for (let i = 0, j = 0; i < stream.length; i += 3, j += 4) {
      const x = base[j],
        y = base[j + 1],
        z = base[j + 2];
      const length = Math.hypot(
        m[0] * x + m[4] * y + m[8] * z,
        m[1] * x + m[5] * y + m[9] * z,
        m[2] * x + m[6] * y + m[10] * z,
      );
      const scale = length === 0 ? 1 : 1 / length;
      const tx = stream[i],
        ty = stream[i + 1],
        tz = stream[i + 2];
      stream[i] = (m[0] * tx + m[4] * ty + m[8] * tz) * scale;
      stream[i + 1] = (m[1] * tx + m[5] * ty + m[9] * tz) * scale;
      stream[i + 2] = (m[2] * tx + m[6] * ty + m[10] * tz) * scale;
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
    bakeTangent(output.tangents1);
    bake(output.positions1, false);
    bake(output.normals1, true, source.normals);
    for (const target of output.extraMorphTargets ?? []) {
      bakeTangent(target.tangents);
      bake(target.positions, false);
      bake(target.normals, true, source.normals);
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

/** Bakes a rotation about the local origin so positive Z points at the target. */
export function orientGeometry(
  source: BufferGeometry,
  target: Vector3,
  up = new Vector3(0, 1, 0),
): BufferGeometry {
  return transformGeometry(
    source,
    new Matrix4().lookAt(target, new Vector3(), up),
  );
}
