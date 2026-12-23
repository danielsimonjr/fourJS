import { rhinoError } from "./rhino-error.js";

/** Bits resolved by one table lookup. Longer codes finish with a canonical search. */
const FAST_BITS = 10;
const LENGTH_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

interface Huffman {
  /** Entries hold symbol << 4 | bit length, or zero when the code is longer than FAST_BITS or unused. */
  readonly fast: Uint16Array;
  /** Number of codes at every bit length. */
  readonly counts: Uint16Array;
  /** Symbols ordered by code. */
  readonly symbols: Uint16Array;
}

function huffman(lengths: Uint8Array): Huffman {
  const counts = new Uint16Array(16);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const offsets = new Uint16Array(17);
  const nextCode = new Uint16Array(17);
  let available = 1,
    used = 0;
  for (let bits = 1; bits < 16; bits++) {
    available = available * 2 - counts[bits];
    if (available < 0) rhinoError("Invalid 3DM deflate code lengths.");
    used += counts[bits];
    offsets[bits + 1] = used;
    nextCode[bits + 1] = (nextCode[bits] + counts[bits]) << 1;
  }
  // RFC 1951 permits an incomplete code only when it has at most one symbol.
  if (available > 0 && used > 1)
    rhinoError("Incomplete 3DM deflate code lengths.");
  const symbols = new Uint16Array(used);
  const fast = new Uint16Array(1 << FAST_BITS);
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    const bits = lengths[symbol];
    if (!bits) continue;
    symbols[offsets[bits]++] = symbol;
    const code = nextCode[bits]++;
    if (bits > FAST_BITS) continue;
    // Codes arrive most significant bit first in a least significant bit first stream.
    let reversed = 0;
    for (let i = 0; i < bits; i++)
      reversed |= ((code >> i) & 1) << (bits - 1 - i);
    for (let i = reversed; i < fast.length; i += 1 << bits)
      fast[i] = (symbol << 4) | bits;
  }
  return { fast, counts, symbols };
}

function fixedLiterals(): Uint8Array {
  return new Uint8Array(288)
    .fill(8, 0, 144)
    .fill(9, 144, 256)
    .fill(7, 256, 280)
    .fill(8, 280);
}

function adler32(data: Uint8Array): number {
  let a = 1,
    b = 0;
  for (let i = 0; i < data.length;) {
    // 5552 is the longest run that cannot overflow 32 bits.
    for (const end = Math.min(data.length, i + 5552); i < end; i++)
      b += a += data[i];
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * Expands one zlib stream (RFC 1950 and 1951) whose decoded length is already known.
 * Memory use is `length` plus two small code tables, whatever the stream claims.
 */
export function inflateRhinoBuffer(
  input: Uint8Array,
  length: number,
): Uint8Array<ArrayBuffer> {
  if (
    input.length < 6 ||
    (input[0] & 15) !== 8 ||
    ((input[0] << 8) | input[1]) % 31 !== 0 ||
    input[1] & 32
  )
    rhinoError("Invalid 3DM zlib header.");
  // One deflate symbol of at least one bit yields at most 258 bytes.
  if (length > input.length * 2064)
    rhinoError("3DM compressed buffer has an impossible size.");
  const output = new Uint8Array(length);
  const inputEnd = input.length - 4;
  let position = 2,
    buffer = 0,
    available = 0,
    written = 0;

  /** Ensures `count` bits, reading zeros past the end so symbol lookahead stays simple. */
  function fill(count: number) {
    while (available < count) {
      if (position < inputEnd) buffer |= input[position] << available;
      else if (position > inputEnd + 3)
        rhinoError("Truncated 3DM deflate stream.");
      position++;
      available += 8;
    }
  }
  function drop(count: number) {
    buffer >>>= count;
    available -= count;
  }
  function bits(count: number): number {
    fill(count);
    const value = buffer & ((1 << count) - 1);
    drop(count);
    return value;
  }
  function symbol({ fast, counts, symbols }: Huffman): number {
    fill(15);
    const entry = fast[buffer & ((1 << FAST_BITS) - 1)];
    if (entry) {
      drop(entry & 15);
      return entry >> 4;
    }
    let code = 0,
      first = 0,
      index = 0;
    for (let length = 1; length < 16; length++) {
      code |= (buffer >> (length - 1)) & 1;
      const count = counts[length];
      if (code < first + count) {
        drop(length);
        return symbols[index + code - first];
      }
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return rhinoError("Invalid 3DM deflate code.");
  }
  function stored() {
    drop(available & 7);
    const size = bits(16);
    if ((bits(16) ^ size) !== 0xffff) rhinoError("Invalid 3DM stored block.");
    // Whole bytes left in the bit buffer belong to the block.
    position -= available >> 3;
    buffer = available = 0;
    if (size > inputEnd - position || size > length - written)
      rhinoError("3DM stored block exceeds its buffer.");
    output.set(input.subarray(position, position + size), written);
    position += size;
    written += size;
  }
  function dynamicTables(): [Huffman, Huffman] {
    const literalCount = bits(5) + 257,
      distanceCount = bits(5) + 1,
      orderCount = bits(4) + 4;
    if (literalCount > 286 || distanceCount > 30)
      rhinoError("Invalid 3DM deflate table size.");
    const order = new Uint8Array(19);
    for (let i = 0; i < orderCount; i++) order[LENGTH_ORDER[i]] = bits(3);
    const codes = huffman(order);
    const lengths = new Uint8Array(literalCount + distanceCount);
    for (let i = 0; i < lengths.length;) {
      const code = symbol(codes);
      if (code < 16) {
        lengths[i++] = code;
        continue;
      }
      if (code === 16 && i === 0) rhinoError("Invalid 3DM deflate repeat.");
      const value = code === 16 ? lengths[i - 1] : 0;
      const repeat =
        code === 16 ? 3 + bits(2) : code === 17 ? 3 + bits(3) : 11 + bits(7);
      if (repeat > lengths.length - i)
        rhinoError("Invalid 3DM deflate repeat.");
      lengths.fill(value, i, i + repeat);
      i += repeat;
    }
    if (!lengths[256]) rhinoError("3DM deflate block has no end code.");
    return [
      huffman(lengths.subarray(0, literalCount)),
      huffman(lengths.subarray(literalCount)),
    ];
  }
  function compressed(literals: Huffman, distances: Huffman) {
    for (;;) {
      const code = symbol(literals);
      if (code < 256) {
        if (written >= length) rhinoError("3DM deflate output is too long.");
        output[written++] = code;
        continue;
      }
      if (code === 256) return;
      if (code > 285) rhinoError("Invalid 3DM deflate length.");
      const step = code - 257;
      let size: number;
      if (step < 8) size = step + 3;
      else if (step === 28) size = 258;
      else {
        const extra = (step >> 2) - 1;
        size = ((4 + (step & 3)) << extra) + 3 + bits(extra);
      }
      const slot = symbol(distances);
      if (slot > 29) rhinoError("Invalid 3DM deflate distance.");
      const extra = slot < 4 ? 0 : (slot >> 1) - 1;
      const distance =
        slot < 4 ? slot + 1 : ((2 + (slot & 1)) << extra) + 1 + bits(extra);
      if (distance > written || size > length - written)
        rhinoError("3DM deflate reference is out of range.");
      const from = written - distance;
      // Overlapping copies repeat bytes written by this same reference.
      for (let i = 0; i < size; i++) output[written + i] = output[from + i];
      written += size;
    }
  }

  // zlib never emits a nonfinal block for fewer than 128 symbols. Without this
  // bound a stream of empty blocks could rebuild the code tables indefinitely.
  let blocks = 16 + Math.ceil(length / 64);
  let fixed: [Huffman, Huffman] | undefined;
  for (let last = 0; !last;) {
    if (blocks-- === 0) rhinoError("3DM deflate stream has too many blocks.");
    last = bits(1);
    const type = bits(2);
    if (type === 0) stored();
    else if (type === 1)
      compressed(
        ...(fixed ??= [
          huffman(fixedLiterals()),
          huffman(new Uint8Array(32).fill(5)),
        ]),
      );
    else if (type === 2) compressed(...dynamicTables());
    else rhinoError("Invalid 3DM deflate block type.");
  }
  position -= available >> 3;
  if (written !== length || position !== inputEnd)
    rhinoError("3DM compressed buffer has the wrong size.");
  const sum =
    (input[inputEnd] << 24) |
    (input[inputEnd + 1] << 16) |
    (input[inputEnd + 2] << 8) |
    input[inputEnd + 3];
  if (sum >>> 0 !== adler32(output))
    rhinoError("3DM compressed buffer failed its checksum.");
  return output;
}
