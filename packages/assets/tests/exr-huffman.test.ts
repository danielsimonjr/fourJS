import { expect, it } from "vitest";
import { encodeExrHuffman, decodeExrHuffman } from "../src/exr-huffman.js";

function stream(lengths: number[], bits: string) {
  const table = lengths.map((n) => n.toString(2).padStart(6, "0")).join("");
  const pack = (b: string) =>
    Uint8Array.from(b.match(/.{1,8}/g) ?? [], (v) =>
      parseInt(v.padEnd(8, "0"), 2),
    );
  const code = pack(table),
    data = pack(bits),
    out = new Uint8Array(20 + code.length + data.length),
    view = new DataView(out.buffer);
  view.setUint32(4, lengths.length - 1, true);
  view.setUint32(8, code.length, true);
  view.setUint32(12, bits.length, true);
  out.set(code, 20);
  out.set(data, 20 + code.length);
  return out;
}
it("reads full 58-bit OpenEXR codes without truncation and refuses incomplete or oversubscribed tables", () => {
  const lengths = Array.from({ length: 57 }, (_, i) => i + 1).concat(58, 58);
  const out = new Uint16Array(2);
  decodeExrHuffman(stream(lengths, "0".repeat(58) + "1"), out);
  expect([...out]).toEqual([57, 0]);
  for (const values of [
    [2, 2],
    [1, 1, 1],
    [0, 0],
  ])
    expect(() => decodeExrHuffman(stream(values, "0"), out)).toThrow(/Huffman/);
});
it("checks repeat source, repeat count, truncation, and exact number of decoded words", () => {
  const out = new Uint16Array(3);
  decodeExrHuffman(stream([1, 1], "0100000010"), out);
  for (const bad of ["100000001", "0100000100", "01", "00", "0000"])
    expect(() => decodeExrHuffman(stream([1, 1], bad), out)).toThrow(/Huffman/);
  expect(() => decodeExrHuffman(new Uint8Array(19), out)).toThrow(/Huffman/);
});
it("bounds encoded bytes and handles sparse tables, long repeats and the maximum symbol", () => {
  const words = Uint16Array.from({ length: 1024 }, (_, i) =>
    i < 700 ? 65535 : [2, 4, 7, 2000][i % 4],
  );
  const packed = encodeExrHuffman(words, 2048)!;
  const dst = new Uint16Array(words.length);
  decodeExrHuffman(packed, dst);
  expect(dst).toEqual(words);
  for (const limit of [10, 21, packed.length - 1])
    expect(encodeExrHuffman(words, limit)).toBeNull();
  expect(encodeExrHuffman(new Uint16Array(), 80)).toBeNull();
});
it("decodes a table of thousands of 57-bit codes", () => {
  // 2^15 symbols share a 42-bit zero prefix. The other 42 lengths complete the tree.
  const lengths = Array<number>(32768)
    .fill(57)
    .concat(Array.from({ length: 42 }, (_, i) => 42 - i));
  const deep = (symbol: number) =>
    "0".repeat(42) + symbol.toString(2).padStart(15, "0");
  const out = new Uint16Array(6);
  decodeExrHuffman(
    stream(
      lengths,
      deep(5) + deep(32767) + "0".repeat(41) + "1" + "1" + "00000011",
    ),
    out,
  );
  expect([...out]).toEqual([5, 32767, 32768, 32768, 32768, 32768]);
});
