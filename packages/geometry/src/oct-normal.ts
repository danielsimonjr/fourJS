/**
 * Projects each xyz normal onto a folded octahedron and stores two signed
 * integers. Direction is preserved independently of input length. A pair of
 * minimum integers represents an authored zero normal.
 */
export function packOctNormals(
  normals: Float32Array,
  bits: 8 | 16 = 8,
): Int8Array | Int16Array {
  if (normals.length % 3)
    throw new RangeError("Expected complete normal triples.");
  if (bits !== 8 && bits !== 16)
    throw new RangeError("Expected 8 or 16 normal bits.");
  const count = (normals.length / 3) * 2;
  const packed = bits === 8 ? new Int8Array(count) : new Int16Array(count);
  const max = 2 ** (bits - 1) - 1;
  for (let i = 0, j = 0; i < normals.length; i += 3, j += 2) {
    const x = normals[i],
      y = normals[i + 1],
      z = normals[i + 2];
    const length = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (!Number.isFinite(length))
      throw new RangeError("Expected finite normal components.");
    if (length === 0) {
      packed[j] = packed[j + 1] = -max - 1;
      continue;
    }
    const u = x / length,
      v = y / length;
    packed[j] = Math.round(
      max * (z < 0 ? (1 - Math.abs(v)) * (x < 0 ? -1 : 1) : u),
    );
    packed[j + 1] = Math.round(
      max * (z < 0 ? (1 - Math.abs(u)) * (y < 0 ? -1 : 1) : v),
    );
  }
  return packed;
}

/** Restores unit directions and zero normals from their two-component octahedral representation. */
export function unpackOctNormals(packed: Int8Array | Int16Array): Float32Array {
  if (packed.length % 2)
    throw new RangeError("Expected complete packed normal pairs.");
  const max = 2 ** (packed.BYTES_PER_ELEMENT * 8 - 1) - 1;
  const result = new Float32Array((packed.length / 2) * 3);
  for (let i = 0, j = 0; i < packed.length; i += 2, j += 3) {
    if (packed[i] === -max - 1 && packed[i + 1] === -max - 1) continue;
    const u = Math.max(-1, packed[i] / max),
      v = Math.max(-1, packed[i + 1] / max);
    const z = 1 - Math.abs(u) - Math.abs(v);
    const x = z < 0 ? (1 - Math.abs(v)) * (u < 0 ? -1 : 1) : u;
    const y = z < 0 ? (1 - Math.abs(u)) * (v < 0 ? -1 : 1) : v;
    const length = Math.hypot(x, y, z);
    result[j] = x / length;
    result[j + 1] = y / length;
    result[j + 2] = z / length;
  }
  return result;
}
