import { expect, it } from "vitest";
import { hashArray, hashString } from "three/tsl";
import { createChecksum, hashFloats, hashText } from "../src/index.js";

// Independent encoding of the native §33 float grid into little-endian signed 64-bit words.
function expected(values) {
  const bytes = new ArrayBuffer(8),
    view = new DataView(bytes);
  let state = 2166136261n;
  for (const value of values) {
    view.setBigInt64(0, BigInt(Math.round(value * 1e6)), true);
    for (const byte of new Uint8Array(bytes))
      state = BigInt.asUintN(32, (state ^ BigInt(byte)) * 16777619n);
  }
  return Number(state);
}

it("hashes shader names and ordered inputs with r187 hashString and hashArray as references", () => {
  const names = [
    ["", 3338908027751811],
    ["scene", 6382865210447835],
    ["scené", 6903842927325702],
    ["🚦", 7922484817795407],
    ["\ud800", 8925071026939333],
    ["\0", 4446763975410778],
    ["abc", 5059922895146125],
    ["cba", 4410048210099643],
  ];
  for (const [label, original] of names) {
    const codes = Array.from({ length: label.length }, (_, i) =>
      label.charCodeAt(i),
    );
    expect(hashString(label)).toBe(original);
    expect(hashArray(codes)).toBe(original);
    expect(hashText(label)).toBe(expected(codes));
    expect(hashText(label)).toBe(hashFloats(codes));
  }
  expect(new Set(names.map(([s]) => hashText(s))).size).toBe(names.length);
  for (const [words, digest] of [
    [[], 3338908027751811],
    [[0, 1, 255], 1016439191523610],
    [[-3, 4, 2], 5705525016766747],
    [[4, -3, 2], 7856155939209102],
  ]) {
    expect(hashArray(words)).toBe(digest);
    expect(hashFloats(new Int32Array(words))).toBe(expected(words));
  }
  const stream = createChecksum();
  stream.addText("s");
  stream.addText("cene");
  expect(stream.digest()).toBe(hashText("scene"));
  stream.addFloats([2.125, -3]);
  expect(stream.digest()).toBe(expected([115, 99, 101, 110, 101, 2.125, -3]));
  expect(hashArray([7.125, 4])).toBe(hashArray([7.875, 4]));
  expect(hashFloats([7.125, 4])).not.toBe(hashFloats([7.875, 4]));
});
