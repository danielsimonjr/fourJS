import { BufferAttribute, type WebglBufferUsage } from "@fourjs/geometry";

/** Pending upload hints use scalar offsets into the author's storage. */
export interface AttributeRange {
  start: number;
  count: number;
}

/** Validate a pending range before storing it or publishing direct writes. */
export function attributeRange(length: number, start: number, count: number) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    start < 0 ||
    count < 1 ||
    start + count > length
  )
    throw new RangeError("Update range outside attribute storage.");
  return { start, count };
}

/** Use the same allocation hint validation as a native named shader input. */
export function attributeUsage(usage: WebglBufferUsage) {
  return new BufferAttribute(new Uint8Array(0), 1, false, "vertex", usage)
    .webglUsage;
}
