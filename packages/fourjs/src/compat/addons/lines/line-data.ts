import type { BufferGeometry } from "../../geometry.js";
import { requireReadableFields } from "../../gl-buffer-attribute.js";

const maxSegments = 1_048_576;

/** A contiguous array of XYZ or RGB triples. */
export type Tuples = ArrayLike<number>;

/** Validate before expanding a connected path into endpoint pairs. */
export function checkedLength(values: Tuples, connected: boolean) {
  const n = values.length;
  if (
    !Number.isSafeInteger(n) ||
    n < 0 ||
    n % (connected ? 3 : 6) !== 0 ||
    (connected ? n / 3 - 1 : n / 6) > maxSegments
  )
    throw new RangeError(
      "Expected complete triples and up to 1048576 wide-line segments.",
    );
  return n;
}

/** Flatten a source geometry's index before converting to endpoint pairs. */
export function vertices(source: BufferGeometry) {
  requireReadableFields(source);
  const position = source.getAttribute("position");
  if (!position || position.itemSize < 3)
    throw new TypeError("Expected XYZ line positions.");
  const count = source.index?.count ?? position.count;
  if (count > maxSegments * 2)
    throw new RangeError("Too many wide-line endpoints.");
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const j = source.index?.getX(i) ?? i;
    if (j >= position.count) throw new RangeError("Invalid line vertex index.");
    data[i * 3] = position.getX(j);
    data[i * 3 + 1] = position.getY(j);
    data[i * 3 + 2] = position.getZ(j);
  }
  return data;
}
