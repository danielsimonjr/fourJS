const signature = [0, 0, 0, 12, 74, 88, 76, 32, 13, 10, 135, 10];

/** Reads only the prefix needed for the codestream SizeHeader, including segmented containers. */
function prefix(bytes: Uint8Array): Uint8Array {
  if (bytes[0] === 255 && bytes[1] === 10) return bytes;
  if (!signature.every((v, i) => bytes[i] === v))
    throw new Error("Invalid JPEG XL signature.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = new Uint8Array(12);
  let used = 0,
    index = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    let size = view.getUint32(at),
      start = at + 8;
    const type = view.getUint32(at + 4);
    if (size === 1) {
      if (start + 8 > bytes.length) break;
      size = Number(view.getBigUint64(start));
      start += 8;
    } else if (size === 0) size = bytes.length - at;
    const end = at + size;
    if (!Number.isSafeInteger(end) || end < start || end > bytes.length) break;
    if (type === 0x6a786c63) return bytes.subarray(start, end);
    if (type === 0x6a786c70) {
      if (start + 4 > end || (view.getUint32(start) & 0x7fffffff) !== index++)
        break;
      start += 4;
      const n = Math.min(end - start, head.length - used);
      head.set(bytes.subarray(start, start + n), used);
      used += n;
      if (used === head.length) return head;
    }
    at = end;
  }
  return head.subarray(0, used);
}

/** Reads the coded dimensions before a JPEG XL image decoder can allocate pixel storage. */
export function probeJxlSize(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  const head = prefix(bytes);
  if (head[0] !== 255 || head[1] !== 10)
    throw new Error("Missing JPEG XL codestream.");
  let bit = 16;
  function bits(count: number): number {
    if (bit + count > head.length * 8)
      throw new Error("Truncated JPEG XL dimensions.");
    let value = 0;
    for (let i = 0; i < count; i++, bit++)
      value += ((head[bit >> 3] >> (bit % 8)) & 1) * 2 ** i;
    return value;
  }
  const small = bits(1) !== 0;
  const dimension = () =>
    small ? 8 * (1 + bits(5)) : 1 + bits([9, 13, 18, 30][bits(2)]);
  const height = dimension(),
    ratio = bits(3);
  const ratios = [
    [1, 1],
    [12, 10],
    [4, 3],
    [3, 2],
    [16, 9],
    [5, 4],
    [2, 1],
  ];
  const width = ratio
    ? Math.floor((height * ratios[ratio - 1][0]) / ratios[ratio - 1][1])
    : dimension();
  return { width, height };
}
