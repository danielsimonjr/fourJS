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
  if (source)
    for (let i = 0; i < count; i++) {
      const index = source[i];
      if (!Number.isSafeInteger(index) || index < 0 || index >= vertexCount)
        throw new RangeError("Draw index outside vertex stream.");
    }
  const Index = vertexCount <= 65536 ? Uint16Array : Uint32Array;
  if (count < (lines ? 2 : 3)) return new Index(0);
  const outputCount = lines
    ? 2 * (mode === "line-loop" ? count : count - 1)
    : 3 * (count - 2);
  const output = new Index(outputCount);
  const at = (index: number): number => (source ? source[index] : index);
  if (lines) {
    for (let i = 0; i < outputCount / 2; i++) {
      output[2 * i] = at(i);
      output[2 * i + 1] = at((i + 1) % count);
    }
  } else {
    for (let i = 0; i < count - 2; i++) {
      const odd = mode === "triangle-strip" && (i & 1) !== 0;
      output[3 * i] = at(mode === "triangle-fan" ? 0 : odd ? i + 1 : i);
      output[3 * i + 1] = at(odd ? i : i + 1);
      output[3 * i + 2] = at(i + 2);
    }
  }
  return output;
}
