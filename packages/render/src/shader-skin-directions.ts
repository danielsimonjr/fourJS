function apply(
  m: Float64Array,
  input: Float32Array,
  output: Float32Array,
  offset: number,
) {
  const x = input[offset],
    y = input[offset + 1],
    z = input[offset + 2];
  output[offset] = m[0] * x + m[4] * y + m[8] * z;
  output[offset + 1] = m[1] * x + m[5] * y + m[9] * z;
  output[offset + 2] = m[2] * x + m[6] * y + m[10] * z;
}

/** A vertex shader receives the raw weighted linear transform of each local direction. */
export function transformShaderSkinDirections(
  m: Float64Array,
  vertex: number,
  normals?: Float32Array,
  outNormals?: Float32Array,
  tangents?: Float32Array,
  outTangents?: Float32Array,
): void {
  if (normals && outNormals) apply(m, normals, outNormals, 3 * vertex);
  if (tangents && outTangents) {
    apply(m, tangents, outTangents, 4 * vertex);
    outTangents[4 * vertex + 3] = tangents[4 * vertex + 3];
  }
}
