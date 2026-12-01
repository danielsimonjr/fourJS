// Emit complete scalar words, low bytes of independently shifted vector lanes,
// and the significant RGB bytes of the rounded PCG hash.
export function integerOperatorCases(a) {
  const out = [];
  const uint = (n) => a.word(n);
  const bytes = (word) => a.float4(a.op("unpack4xU8", word));
  const x = 0x8fad37bc,
    y = 0x5ea0ce91;
  for (const [op, expected] of [
    ["bitAnd", x & y],
    ["bitOr", x | y],
    ["bitXor", x ^ y],
    ["bitNot", ~x],
    ["shiftLeft", x << 7],
    ["shiftRight", x >>> 7],
  ]) {
    const other = op.startsWith("shift") ? uint(7) : uint(y);
    out.push([
      op,
      bytes(a.integerOp(op, uint(x), ...(op === "bitNot" ? [] : [other]))),
      expected,
    ]);
  }
  for (const [name, type, words, counts] of [
    [
      "signed vector shift",
      "ivec4",
      [-1, -2147483648, -65536, 0x7fffffff],
      [31, 31, 12, 27],
    ],
    [
      "unsigned broadcast shift",
      "uvec4",
      [0x80000000, 0x6789abcd, 0, 0xffffffff],
      23,
    ],
  ]) {
    const shifted = a.integerOp(
      "shiftRight",
      a.value(type, words),
      Array.isArray(counts)
        ? a.value("uvec4", counts)
        : a.broadcastCount(counts),
    );
    const packed = a.op(type === "ivec4" ? "pack4xI8" : "pack4xU8", shifted);
    const expected = words.reduce((acc, word, i) => {
      const shift = Array.isArray(counts) ? counts[i] : counts;
      return (
        acc |
        (((type === "ivec4" ? word >> shift : word >>> shift) & 255) << (8 * i))
      );
    }, 0);
    out.push([name, bytes(packed), expected]);
  }
  for (const seed of [0, 1, 435, 0x80000001, 0xffffffff]) {
    const state = (Math.imul(seed, 747796405) + 2891336453) >>> 0;
    const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737);
    const hash = Math.fround(((word >>> 22) ^ word) >>> 0) * 2 ** -32;
    const expected = Math.floor(Math.fround(hash * 0xffffff));
    const scaled = a.scale(a.integerOp("hash", uint(seed)), 0xffffff);
    out.push([
      "hash " + seed,
      a.vec4(...[1, 256, 65536].map((k) => a.byte(scaled, k)), 0),
      expected,
    ]);
  }
  return out;
}
