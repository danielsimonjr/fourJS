import type { NodeMaterialBuilder } from "./node-material-builder.js";

/** Derives camera right/up axes from an orthographic or asymmetric perspective projection. */
export function graphCameraBasis(b: NodeMaterialBuilder) {
  const rows = b.viewProjection().transpose();
  const w = rows.multiply([0, 0, 0, 1]).swizzle("xyz");
  const w2 = w.dot(w);
  function axis(vector: readonly number[]) {
    const row = rows.multiply(vector).swizzle("xyz");
    return row
      .subtract(w.multiply(row.dot(w).divide(w2.max(1e-12))))
      .normalize();
  }
  const right = axis([1, 0, 0, 0]),
    up = axis([0, 1, 0, 0]);
  return { right, up, w2 };
}
