/** Connected primitive topologies that expand into independent line or triangle draws. */
export type ConnectedTopology =
  "line-loop" | "line-strip" | "triangle-strip" | "triangle-fan";

/** Builds draw indices without duplicating any vertex attributes. Missing indices use vertex order. */
export function expandDrawIndices(
  mode: ConnectedTopology,
  vertexCount: number,
  source?: ArrayLike<number>,
): Uint16Array | Uint32Array {
  if (
    !Number.isSafeInteger(vertexCount) ||
    vertexCount < 0 ||
    vertexCount > 2 ** 32
  )
    throw new RangeError("Invalid vertex count.");
  const count = source?.length ?? vertexCount;
  const lines = mode === "line-loop" || mode === "line-strip";
  if (!lines && mode !== "triangle-strip" && mode !== "triangle-fan")
    throw new RangeError("Invalid connected topology.");
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("Invalid draw index count.");
  if (source) {
    if (
      source instanceof Uint16Array ||
      source instanceof Uint32Array ||
      source instanceof Uint8Array
    ) {
      for (let i = 0; i < count; i++) {
        if (source[i] >= vertexCount)
          throw new RangeError("Draw index outside vertex stream.");
      }
    } else {
      for (let i = 0; i < count; i++) {
        const index = source[i];
        if (!Number.isSafeInteger(index) || index < 0 || index >= vertexCount)
          throw new RangeError("Draw index outside vertex stream.");
      }
    }
  }
  const Index = vertexCount <= 65536 ? Uint16Array : Uint32Array;
  if (count < (lines ? 2 : 3)) return new Index(0);
  if (lines) {
    const loop = mode === "line-loop";
    const segments = loop ? count : count - 1;
    const output = new Index(segments * 2);
    const open = count - 1;
    if (source) {
      for (let i = 0, o = 0; i < open; i++, o += 2) {
        output[o] = source[i];
        output[o + 1] = source[i + 1];
      }
      if (loop) {
        output[open * 2] = source[open];
        output[open * 2 + 1] = source[0];
      }
    } else {
      for (let i = 0, o = 0; i < open; i++, o += 2) {
        output[o] = i;
        output[o + 1] = i + 1;
      }
      if (loop) {
        output[open * 2] = open;
        output[open * 2 + 1] = 0;
      }
    }
    return output;
  }
  const tris = count - 2;
  const output = new Index(tris * 3);
  if (mode === "triangle-fan") {
    if (source) {
      const root = source[0];
      for (let i = 0, o = 0; i < tris; i++, o += 3) {
        output[o] = root;
        output[o + 1] = source[i + 1];
        output[o + 2] = source[i + 2];
      }
    } else {
      for (let i = 0, o = 0; i < tris; i++, o += 3) {
        output[o] = 0;
        output[o + 1] = i + 1;
        output[o + 2] = i + 2;
      }
    }
    return output;
  }
  // triangle-strip: alternate winding for odd triangles
  if (source) {
    for (let i = 0, o = 0; i < tris; i++, o += 3) {
      if ((i & 1) !== 0) {
        output[o] = source[i + 1];
        output[o + 1] = source[i];
      } else {
        output[o] = source[i];
        output[o + 1] = source[i + 1];
      }
      output[o + 2] = source[i + 2];
    }
  } else {
    for (let i = 0, o = 0; i < tris; i++, o += 3) {
      if ((i & 1) !== 0) {
        output[o] = i + 1;
        output[o + 1] = i;
      } else {
        output[o] = i;
        output[o + 1] = i + 1;
      }
      output[o + 2] = i + 2;
    }
  }
  return output;
}
