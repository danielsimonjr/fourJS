/** Transferable, nonindexed tile triangle positions and smoothing angle. */
export interface TileNormalRequest {
  positions: Float32Array;
  angle: number;
}

/** Computes r187 quantized normals for a nonindexed position stream. Keep dependencies local for worker serialization. */
export function tileNormals({
  positions,
  angle,
}: TileNormalRequest): Float32Array {
  const faces = new Float64Array(positions.length / 3);
  const buckets = new Map<string, number[]>();
  const corners: number[][] = [];
  const multiplier = (1 + 1e-10) * 100;
  for (let i = 0; i < positions.length; i += 9) {
    const ax = positions[i + 6] - positions[i + 3],
      ay = positions[i + 7] - positions[i + 4],
      az = positions[i + 8] - positions[i + 5],
      bx = positions[i] - positions[i + 3],
      by = positions[i + 1] - positions[i + 4],
      bz = positions[i + 2] - positions[i + 5];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    faces.set([x * inv, y * inv, z * inv], i / 3);
    for (let j = i; j < i + 9; j += 3) {
      const key = [positions[j], positions[j + 1], positions[j + 2]]
        .map((v) => (v * multiplier) | 0)
        .join(",");
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = []));
      bucket.push(i / 3);
      corners.push(bucket);
    }
  }
  const result = new Float32Array(positions.length),
    threshold = Math.cos(angle);
  for (let i = 0; i < corners.length; i++) {
    const f = i - (i % 3);
    let x = 0,
      y = 0,
      z = 0;
    for (const j of corners[i]) {
      if (
        faces[f] * faces[j] +
          faces[f + 1] * faces[j + 1] +
          faces[f + 2] * faces[j + 2] >
        threshold
      ) {
        x += faces[j];
        y += faces[j + 1];
        z += faces[j + 2];
      }
    }
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    result.set([x * inv, y * inv, z * inv], 3 * i);
  }
  return result;
}
