import { FourError } from "@fourjs/core";

function invalid(): never {
  throw new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    "Invalid OpenEXR PIZ Huffman stream.",
  );
}
class Bits {
  at = 0;
  constructor(
    readonly data: Uint8Array,
    readonly limit: number,
  ) {}
  read(n: number) {
    if (n > this.limit - this.at) invalid();
    let value = 0;
    while (n--) {
      value =
        value * 2 +
        ((this.data[Math.floor(this.at / 8)] >>> (7 - (this.at & 7))) & 1);
      this.at++;
    }
    return value;
  }
}
// EXR assigns low codes to the longest symbols, with ties in symbol order.
function canonical(
  lengths: Uint8Array,
  visit: (id: number, code: bigint, n: number) => void,
) {
  const counts = new Uint32Array(59);
  for (const length of lengths) counts[length]++;
  const next = Array<bigint>(59).fill(0n);
  let code = 0n;
  for (let n = 58; n > 0; n--) {
    next[n] = code;
    const end = code + BigInt(counts[n]);
    if (end & 1n) invalid();
    code = end >> 1n;
  }
  if (code !== 1n) invalid();
  for (let id = 0; id < lengths.length; id++) {
    const n = lengths[id];
    if (n) visit(id, next[n]++, n);
  }
}

/** Decodes one bounded OpenEXR canonical Huffman table and its word stream. */
export function decodeExrHuffman(bytes: Uint8Array, output: Uint16Array): void {
  if (bytes.length < 20) invalid();
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = d.getUint32(0, true),
    last = d.getUint32(4, true),
    tableSize = d.getUint32(8, true),
    nBits = d.getUint32(12, true);
  if (
    first >= last ||
    last > 65536 ||
    tableSize + Math.ceil(nBits / 8) !== bytes.length - 20
  )
    invalid();
  const lengths = new Uint8Array(last + 1);
  const table = new Bits(bytes.subarray(20, 20 + tableSize), tableSize * 8);
  for (let id = first; id <= last;) {
    const n = table.read(6);
    if (n <= 58) lengths[id++] = n;
    else {
      const run = n === 63 ? table.read(8) + 6 : n - 57;
      if (run > last - id + 1) invalid();
      id += run;
    }
  }
  if (Math.ceil(table.at / 8) !== tableSize || !lengths[last]) invalid();
  // A complete binary prefix tree with N leaves contains N-1 internal nodes.
  const edges = new Int32Array(2 * lengths.length);
  let nodes = 1;
  canonical(lengths, (symbol, code, n) => {
    // Split the code once: a table of long codes would otherwise spend one
    // arbitrary-precision shift on every bit of every symbol.
    const high = Number(code >> 29n),
      low = Number(code & 0x1fffffffn);
    let node = 0;
    for (let bit = n - 1; bit >= 0; bit--) {
      const edge =
        2 * node + ((bit >= 29 ? high >>> (bit - 29) : low >>> bit) & 1);
      if (bit === 0) edges[edge] = ~symbol;
      else {
        if (!edges[edge]) edges[edge] = nodes++;
        node = edges[edge];
      }
    }
  });
  const data = new Bits(bytes.subarray(20 + tableSize), nBits);
  let written = 0;
  while (data.at < nBits) {
    let node = 0;
    do {
      node = edges[2 * node + data.read(1)];
    } while (node >= 0);
    const symbol = ~node;
    if (symbol === last) {
      const count = data.read(8);
      if (!written || count > output.length - written) invalid();
      output.fill(output[written - 1], written, written + count);
      written += count;
    } else {
      if (written === output.length) invalid();
      output[written++] = symbol;
    }
  }
  if (written !== output.length) invalid();
}

class Writer {
  at = 160;
  constructor(readonly bytes: Uint8Array) {}
  write(value: number, n: number) {
    for (let bit = n - 1; bit >= 0; bit--) {
      if (Math.floor(value / 2 ** bit) % 2)
        this.bytes[Math.floor(this.at / 8)] |= 1 << (7 - (this.at & 7));
      this.at++;
    }
  }
}

/** Encodes EXR words, returning null when the compressed stream cannot improve the byte limit. */
export function encodeExrHuffman(
  words: Uint16Array,
  limit: number,
): Uint8Array | null {
  if (!words.length || limit <= 20) return null;
  const freq = new Float64Array(65537);
  for (const w of words) freq[w]++;
  let first = 0,
    last = 65535;
  while (!freq[first]) first++;
  while (!freq[last]) last--;
  freq[++last] = 1; // repeat-previous-word token
  const leaves: number[] = [];
  for (let i = first; i <= last; i++) if (freq[i]) leaves.push(i);
  leaves.sort((a, b) => freq[a] - freq[b]);
  // Merge the sorted leaf and internal-node queues to build optimal code lengths.
  const n = leaves.length,
    weight = new Float64Array(2 * n - 1),
    parent = new Uint32Array(2 * n - 1);
  for (let i = 0; i < n; i++) weight[i] = freq[leaves[i]];
  let leaf = 0,
    branch = n;
  const take = (end: number) =>
    leaf < n && (branch === end || weight[leaf] <= weight[branch])
      ? leaf++
      : branch++;
  for (let i = n; i < weight.length; i++) {
    const a = take(i),
      b = take(i);
    weight[i] = weight[a] + weight[b];
    parent[a] = parent[b] = i;
  }
  const depths = new Uint8Array(weight.length),
    lengths = new Uint8Array(last + 1);
  for (let i = weight.length - 2; i >= 0; i--)
    depths[i] = depths[parent[i]] + 1;
  for (let i = 0; i < n; i++) lengths[leaves[i]] = depths[i];
  const codes = new Float64Array(last + 1);
  canonical(lengths, (id, c) => {
    codes[id] = Number(c);
  });
  const out = new Uint8Array(limit),
    writer = new Writer(out);
  for (let i = first; i <= last;) {
    if (lengths[i]) writer.write(lengths[i++], 6);
    else {
      const start = i++;
      while (i <= last && !lengths[i] && i - start < 261) i++;
      const run = i - start;
      if (run >= 6) {
        writer.write(63, 6);
        writer.write(run - 6, 8);
      } else writer.write(run === 1 ? 0 : 57 + run, 6);
    }
    if (writer.at >= limit * 8) return null;
  }
  writer.at = Math.ceil(writer.at / 8) * 8;
  const dataStart = writer.at;
  for (let i = 0; i < words.length;) {
    const symbol = words[i++],
      start = i;
    while (i < words.length && words[i] === symbol && i - start < 255) i++;
    const repeat = i - start;
    writer.write(codes[symbol], lengths[symbol]);
    if (repeat * lengths[symbol] > lengths[last] + 8) {
      writer.write(codes[last], lengths[last]);
      writer.write(repeat, 8);
    } else
      for (let k = 0; k < repeat; k++)
        writer.write(codes[symbol], lengths[symbol]);
    if (writer.at >= limit * 8) return null;
  }
  if (writer.at - dataStart > 0xffffffff) return null;
  const d = new DataView(out.buffer);
  d.setUint32(0, first, true);
  d.setUint32(4, last, true);
  d.setUint32(8, dataStart / 8 - 20, true);
  d.setUint32(12, writer.at - dataStart, true);
  return out.subarray(0, Math.ceil(writer.at / 8));
}
