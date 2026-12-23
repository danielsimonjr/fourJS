// A synchronous reader for zlib data. Pages bundled as classic scripts cannot
// await DecompressionStream while they load.

const LENGTHS = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
];
const DISTANCES = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];
const lengthBits = (i) => (i < 8 || i === 28 ? 0 : (i >> 2) - 1);
const distanceBits = (i) => (i < 4 ? 0 : (i >> 1) - 1);

/** Count codes per length and list symbols in canonical order. */
function huffman(lengths) {
  const counts = new Uint16Array(16);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const symbols = [];
  for (let length = 1; length < 16; length++)
    lengths.forEach((l, symbol) => l === length && symbols.push(symbol));
  return { counts, symbols };
}

const FIXED = [
  huffman(
    Array.from({ length: 288 }, (_, i) =>
      i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8,
    ),
  ),
  huffman(Array(30).fill(5)),
];

/** Decompress zlib data written by a trusted recorder. */
export function inflate(input) {
  const output = [];
  let at = 2; // skip the zlib header
  let bit = 0;

  function bits(count) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      if (at >= input.length) throw new RangeError("Truncated zlib data.");
      value |= ((input[at] >> bit) & 1) << i;
      if (++bit === 8) {
        bit = 0;
        at++;
      }
    }
    return value;
  }

  function symbol({ counts, symbols }) {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length++) {
      code |= bits(1);
      const count = counts[length];
      if (code - first < count) return symbols[index + code - first];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new RangeError("Invalid zlib code.");
  }

  function dynamicTables() {
    const literals = bits(5) + 257;
    const distances = bits(5) + 1;
    const codes = Array(19).fill(0);
    const total = bits(4) + 4;
    for (let i = 0; i < total; i++) codes[ORDER[i]] = bits(3);
    const table = huffman(codes);
    const lengths = [];
    while (lengths.length < literals + distances) {
      const code = symbol(table);
      if (code < 16) lengths.push(code);
      else {
        const value = code === 16 ? lengths.at(-1) : 0;
        const repeat =
          code === 16 ? bits(2) + 3 : code === 17 ? bits(3) + 3 : bits(7) + 11;
        for (let i = 0; i < repeat; i++) lengths.push(value);
      }
    }
    return [
      huffman(lengths.slice(0, literals)),
      huffman(lengths.slice(literals)),
    ];
  }

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      if (bit) at++;
      bit = 0;
      const length = input[at] | (input[at + 1] << 8);
      at += 4;
      for (let i = 0; i < length; i++) output.push(input[at++]);
      continue;
    }
    const [literals, distances] = type === 1 ? FIXED : dynamicTables();
    for (;;) {
      const code = symbol(literals);
      if (code === 256) break;
      if (code < 256) {
        output.push(code);
        continue;
      }
      const length = LENGTHS[code - 257] + bits(lengthBits(code - 257));
      const slot = symbol(distances);
      const from = output.length - DISTANCES[slot] - bits(distanceBits(slot));
      for (let i = 0; i < length; i++) output.push(output[from + i]);
    }
  }
  return Uint8Array.from(output);
}
