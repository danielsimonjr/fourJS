/**
 * Attribute bitstreams from glTF KHR_meshopt_compression, Appendix A, mode 0.
 * Version 0 is the EXT format. Each block stores deltas by byte column.
 */
const widths = [
  [0, 1, 2, 4], // version 1, control 0
  [1, 2, 4, 8], // version 1, control 1
  [0, 2, 4, 8], // version 0
];

function reject(reason: string): never {
  throw new Error("Invalid meshopt attribute stream: " + reason);
}

function signed(code: number) {
  return (code >>> 1) ^ -(code & 1);
}

/** Decode one complete attribute view before applying any glTF filter.
 * Scratch storage covers just one four-byte channel of at most 256 elements. */
export function decodeAttributes(
  target: Uint8Array,
  count: number,
  stride: number,
  source: Uint8Array,
): void {
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isInteger(stride) ||
    stride < 4 ||
    stride > 256 ||
    stride % 4 ||
    count * stride !== target.length ||
    target.length > 64 * 1024 * 1024
  )
    reject("invalid element count, stride or output size");
  if (
    source.buffer === target.buffer &&
    source.byteOffset < target.byteOffset + target.length &&
    target.byteOffset < source.byteOffset + source.length
  )
    reject("input and output overlap");

  const v1 = source[0] === 0xa1;
  if (!v1 && source[0] !== 0xa0) reject("unknown version");
  const channels = v1 ? stride / 4 : 0;
  const modes = source.length - channels;
  const baseline = modes - stride;
  const end = source.length - Math.max(v1 ? 24 : 32, stride + channels);
  if (end <= 1) reject("missing block or baseline");
  for (let i = end; i < baseline; i++)
    if (source[i] !== 0) reject("nonzero tail padding");
  for (let i = modes; i < source.length; i++) {
    const mode = source[i];
    if (mode > 1 && (mode & 15) !== 2) reject("unknown channel mode");
  }

  let cursor = 1;
  function take(bytes: number) {
    const start = cursor;
    cursor += bytes;
    if (cursor > end) reject("truncated block");
    return start;
  }
  const capacity = Math.min(256, Math.floor(512 / stride) * 16);
  const columns = new Uint8Array(4 * capacity);

  function column(offset: number, control: number, rows: number) {
    if (control === 2) {
      columns.fill(0, offset, offset + rows);
      return;
    }
    if (control === 3) {
      const start = take(rows);
      columns.set(source.subarray(start, start + rows), offset);
      return;
    }
    const groups = Math.ceil(rows / 16);
    const header = take(Math.ceil(groups / 4));
    if (groups % 4 && source[cursor - 1] >>> (2 * (groups % 4)))
      reject("nonzero group padding");
    const coding = widths[v1 ? control : 2];
    for (let group = 0; group < groups; group++) {
      const tag = source[header + (group >> 2)] >>> (2 * (group % 4));
      const bits = coding[tag & 3];
      const pos = offset + 16 * group;
      const start = take(2 * bits);
      if (bits === 0) columns.fill(0, pos, pos + 16);
      else if (bits === 8) columns.set(source.subarray(start, start + 16), pos);
      else {
        // A full field selects a literal byte following the packed group.
        // One-bit fields alone are packed least significant bit first.
        const escape = (1 << bits) - 1;
        for (let j = 0; j < 16; j++) {
          const bit = j * bits;
          const shift = bits === 1 ? bit % 8 : 8 - bits - (bit % 8);
          const code = (source[start + (bit >> 3)] >>> shift) & escape;
          columns[pos + j] = code === escape ? source[take(1)] : code;
        }
      }
    }
  }

  const initial = new DataView(
    source.buffer,
    source.byteOffset + baseline,
    stride,
  );
  const result = new DataView(target.buffer, target.byteOffset, target.length);
  for (let row = 0; row < count; row += capacity) {
    const rows = Math.min(count - row, capacity);
    const controls = take(channels);
    const last = row === 0 ? initial : result;
    const previous = row === 0 ? 0 : (row - 1) * stride;
    for (let channel = 0; channel < stride / 4; channel++) {
      const control = v1 ? source[controls + channel] : 0;
      const mode = v1 ? source[modes + channel] : 0;
      const first = channel * 4;
      for (let i = 0; i < 4; i++)
        column(i * capacity, (control >>> (i * 2)) & 3, rows);

      // A channel uses four byte predictors, two little-endian halfwords,
      // or one 32-bit XOR predictor with a fixed bit rotation.
      const step = mode === 0 ? 1 : mode === 1 ? 2 : 4;
      const rotation = mode >>> 4;
      for (let i = 0; i < 4; i += step) {
        const input = i * capacity;
        const base = previous + first + i;
        let output = row * stride + first + i;
        let value =
          step === 1
            ? last.getUint8(base)
            : step === 2
              ? last.getUint16(base, true)
              : last.getUint32(base, true);
        for (let j = input; j < input + rows; j++, output += stride) {
          const lo = columns[j];
          if (step === 1) {
            value += signed(lo);
            target[output] = value;
          } else if (step === 2) {
            value += signed(lo | (columns[j + capacity] << 8));
            result.setUint16(output, value, true);
          } else {
            const delta =
              lo |
              (columns[j + capacity] << 8) |
              (columns[j + 2 * capacity] << 16) |
              (columns[j + 3 * capacity] << 24);
            value ^= (delta >>> rotation) | (delta << (32 - rotation));
            result.setUint32(output, value, true);
          }
        }
      }
    }
  }
  if (cursor !== end) reject("unused bytes before tail");
}
