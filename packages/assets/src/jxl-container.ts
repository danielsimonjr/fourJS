// Adapted from hdrify v2.2.0, jxlContainer.ts (MIT, © 2025 Ben Houston).
// See packages/assets/LICENSE for the full notice.
const signature = [0, 0, 0, 12, 74, 88, 76, 32, 13, 10, 135, 10];

/** Validate box framing without retaining a list of boxes or decoding metadata. */
function scan(bytes: Uint8Array, output?: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let contiguous = -1;
  let length = 0;
  let index = 0;
  let last = false;
  while (offset < bytes.length) {
    if (bytes.length - offset < 8) throw new Error("Truncated JPEG XL box.");
    let size = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    let start = offset + 8;
    if (size === 1) {
      if (bytes.length - start < 8)
        throw new Error("Truncated JPEG XL large box.");
      size = Number(view.getBigUint64(start));
      start += 8;
    } else if (size === 0) size = bytes.length - offset;
    const end = offset + size;
    if (end < start || end > bytes.length)
      throw new Error("Invalid JPEG XL box length.");
    offset = end;
    if (type === 0x6a786c63) {
      // jxlc is the only codestream box when present.
      if (contiguous >= 0 || index)
        throw new Error("Multiple JPEG XL codestreams.");
      contiguous = start;
      length = end - start;
    } else if (type === 0x6a786c70) {
      if (contiguous >= 0 || last || end - start < 4)
        throw new Error("Unexpected JPEG XL codestream part.");
      const part = view.getUint32(start);
      if ((part & 0x7fffffff) !== index++)
        throw new Error("Out of order JPEG XL part.");
      last = part >= 0x80000000;
      start += 4;
      if (output && length < output.length) {
        const count = Math.min(output.length - length, end - start);
        output.set(bytes.subarray(start, start + count), length);
      }
      length += end - start;
    }
  }
  if (contiguous < 0 && !last)
    throw new Error("Incomplete JPEG XL codestream.");
  return { contiguous, length };
}

/**
 * Return a raw codestream or its bounded prefix for the size probe.
 * Segmented inputs are scanned before allocating at most the encoded size.
 * A contiguous stream remains a view into the caller's buffer.
 */
export function jxlCodestream(
  bytes: Uint8Array,
  limit = bytes.length,
): Uint8Array {
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new RangeError("Invalid JPEG XL prefix length.");
  if (bytes[0] === 255 && bytes[1] === 10) return bytes.subarray(0, limit);
  if (!signature.every((v, i) => bytes[i] === v))
    throw new Error("Invalid JPEG XL signature.");
  const { contiguous, length } = scan(bytes);
  const count = Math.min(limit, length);
  if (contiguous >= 0) return bytes.subarray(contiguous, contiguous + count);
  const result = new Uint8Array(count);
  scan(bytes, result);
  return result;
}
