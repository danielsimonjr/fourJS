/** Unsigned Cartesian bytes or unsigned azimuth and Z words for each unit normal. */
export type UnsignedNormalEncoding = "cartesian" | "angles";

/** Packs unit vertex normals into Three r187 DEFAULT or ANGLES storage. */
export function packUnsignedNormals(
  source: Float32Array,
  encoding: UnsignedNormalEncoding,
): Uint8Array | Uint16Array {
  if (source.length % 3)
    throw new RangeError("Expected complete normal triples.");
  if (encoding !== "cartesian" && encoding !== "angles")
    throw new RangeError("Unknown normal encoding.");
  const packed =
    encoding === "cartesian"
      ? new Uint8Array(source.length)
      : new Uint16Array((source.length / 3) * 2);
  let j = 0;
  for (let i = 0; i < source.length; i += 3) {
    const x = source[i],
      y = source[i + 1],
      z = source[i + 2];
    if (!(Math.abs(Math.hypot(x, y, z) - 1) <= 1e-5))
      throw new RangeError("Expected finite unit normals.");
    if (encoding === "angles") {
      packed[j++] = Math.floor((1 + Math.atan2(y, x) / Math.PI) * 32767.5);
      packed[j++] = Math.floor((1 + Math.max(-1, Math.min(1, z))) * 32767.5);
    } else {
      packed[j++] = Math.round((1 + x) * 127.5);
      packed[j++] = Math.round((1 + y) * 127.5);
      packed[j++] = Math.round((1 + z) * 127.5);
    }
  }
  return packed;
}

/** Decodes DEFAULT byte triples or ANGLES word pairs to unit xyz normals. */
export function unpackUnsignedNormals(
  packed: Uint8Array | Uint16Array,
): Float32Array {
  const angles = packed instanceof Uint16Array,
    width = angles ? 2 : 3;
  if (packed.length % width)
    throw new RangeError("Expected complete packed normals.");
  const result = new Float32Array((packed.length / width) * 3);
  for (let i = 0, j = 0; i < packed.length; i += width) {
    if (angles) {
      const phi = (packed[i] / 32767.5 - 1) * Math.PI;
      const z = packed[i + 1] / 32767.5 - 1,
        radius = Math.sqrt(1 - z * z);
      result[j++] = Math.cos(phi) * radius;
      result[j++] = Math.sin(phi) * radius;
      result[j++] = z;
    } else {
      const x = packed[i] / 127.5 - 1,
        y = packed[i + 1] / 127.5 - 1,
        z = packed[i + 2] / 127.5 - 1;
      const length = Math.hypot(x, y, z);
      result[j++] = x / length;
      result[j++] = y / length;
      result[j++] = z / length;
    }
  }
  return result;
}
