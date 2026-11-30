/** Compose column-major local transforms, rejecting unrepresentable output. */
export function multiplyModelMatrices(
  a: Float32Array,
  b: Float32Array,
  overflow: () => never,
): Float32Array {
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      m[4 * c + r] =
        a[r] * b[4 * c] +
        a[4 + r] * b[4 * c + 1] +
        a[8 + r] * b[4 * c + 2] +
        a[12 + r] * b[4 * c + 3];
      if (!Number.isFinite(m[4 * c + r])) overflow();
    }
  return m;
}
