const compressedNormals = new WeakMap<object, "oct" | "angle">();

/** Record an octahedral or angle encoded normal stored on this geometry. Not enumerable. */
export function markCompressedNormal(
  geometry: object,
  encoding: "oct" | "angle" | undefined,
): void {
  if (encoding) compressedNormals.set(geometry, encoding);
  else compressedNormals.delete(geometry);
}

/** Read the encoding recorded by markCompressedNormal, or undefined for plain normals. */
export function compressedNormalEncoding(
  geometry: object,
): "oct" | "angle" | undefined {
  return compressedNormals.get(geometry);
}
