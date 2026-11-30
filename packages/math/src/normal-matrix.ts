import type { Matrix4 } from "./matrix4.js";

type Elements = Float32Array | Float64Array;

/** Writes the inverse-transpose of a model's linear transform. A singular input leaves the target unchanged. */
export function tryWriteNormalMatrix(
  model: Matrix4,
  target: Elements,
  offset = 0,
  columnStride = 3,
): boolean {
  const e = model.elements;
  const n11 = e[0],
    n12 = e[4],
    n13 = e[8],
    n21 = e[1],
    n22 = e[5],
    n23 = e[9],
    n31 = e[2],
    n32 = e[6],
    n33 = e[10];
  const c00 = n33 * n22 - n32 * n23,
    c10 = n32 * n13 - n33 * n12,
    c20 = n23 * n12 - n22 * n13;
  const determinant = n11 * c00 + n21 * c10 + n31 * c20;
  if (determinant === 0) return false;
  const inverse = 1 / determinant;
  target[offset] = c00 * inverse;
  target[offset + 1] = c10 * inverse;
  target[offset + 2] = c20 * inverse;
  offset += columnStride;
  target[offset] = (n31 * n23 - n33 * n21) * inverse;
  target[offset + 1] = (n33 * n11 - n31 * n13) * inverse;
  target[offset + 2] = (n21 * n13 - n23 * n11) * inverse;
  offset += columnStride;
  target[offset] = (n32 * n21 - n31 * n22) * inverse;
  target[offset + 1] = (n31 * n12 - n32 * n11) * inverse;
  target[offset + 2] = (n22 * n11 - n21 * n12) * inverse;
  return true;
}

/**
 * Packs a column-major normal matrix, writing identity for absent or singular models.
 * The caller supplies storage for three columns of three values. Offsets and column
 * strides count elements. Padding between columns is preserved.
 */
export function writeNormalMatrixOrIdentity(
  model: Matrix4 | null,
  target: Elements,
  offset = 0,
  columnStride = 3,
): void {
  if (model && tryWriteNormalMatrix(model, target, offset, columnStride))
    return;
  for (let column = 0; column < 3; column++, offset += columnStride) {
    target[offset] = Number(column === 0);
    target[offset + 1] = Number(column === 1);
    target[offset + 2] = Number(column === 2);
  }
}
