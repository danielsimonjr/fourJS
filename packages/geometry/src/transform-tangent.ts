/** Transforms one tangent as a vector, re-orthogonalizing against its updated normal. */
export function transformTangent(
  source: Float32Array,
  out: Float32Array,
  vertex: number,
  m: ArrayLike<number>,
  normals: Float32Array | undefined,
): void {
  const i = vertex * 4,
    n = vertex * 3;
  const x = source[i],
    y = source[i + 1],
    z = source[i + 2];
  let tx = m[0] * x + m[4] * y + m[8] * z,
    ty = m[1] * x + m[5] * y + m[9] * z,
    tz = m[2] * x + m[6] * y + m[10] * z;
  if (normals) {
    const nx = normals[n],
      ny = normals[n + 1],
      nz = normals[n + 2];
    const dot = tx * nx + ty * ny + tz * nz;
    tx -= dot * nx;
    ty -= dot * ny;
    tz -= dot * nz;
  }
  const length = Math.hypot(tx, ty, tz);
  out[i] = length ? tx / length : 0;
  out[i + 1] = length ? ty / length : 0;
  out[i + 2] = length ? tz / length : 0;
  const det =
    m[0] * (m[5] * m[10] - m[9] * m[6]) -
    m[4] * (m[1] * m[10] - m[9] * m[2]) +
    m[8] * (m[1] * m[6] - m[5] * m[2]);
  out[i + 3] = det < 0 ? -source[i + 3] : source[i + 3];
}
