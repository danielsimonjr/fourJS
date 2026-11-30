import type { Matrix4 } from "./matrix4.js";
import type { Vector3 } from "./vector3.js";

/** Applies a homogeneous point transformation, including its perspective divide. */
export function transformHomogeneousPoint(
  point: Vector3,
  matrix: Matrix4,
): Vector3 {
  const { x, y, z } = point;
  const m = matrix.elements;
  const inverseW = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
  return point.set(
    (m[0] * x + m[4] * y + m[8] * z + m[12]) * inverseW,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) * inverseW,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) * inverseW,
  );
}
