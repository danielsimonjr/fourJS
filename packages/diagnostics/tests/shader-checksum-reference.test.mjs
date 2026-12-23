import { expect, it } from "vitest";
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

it("hashes shader names and ordered inputs over UTF-16 code units like r187 hashString", () => {
  const names = ["", "scene", "scené", "🚦", "\ud800", "\0", "abc", "cba"];
  for (const label of names) {
    const codes = Array.from({ length: label.length }, (_, i) =>
      label.charCodeAt(i),
    );
    expect(hashText(label)).toBe(expected(codes));
    expect(hashText(label)).toBe(hashFloats(codes));
  }
  expect(new Set(names.map(hashText)).size).toBe(names.length);
  for (const words of [[], [0, 1, 255], [-3, 4, 2], [4, -3, 2]])
    expect(hashFloats(new Int32Array(words))).toBe(expected(words));
  const stream = createChecksum();
  stream.addText("s");
  stream.addText("cene");
  expect(stream.digest()).toBe(hashText("scene"));
  stream.addFloats([2.125, -3]);
  expect(stream.digest()).toBe(expected([115, 99, 101, 110, 101, 2.125, -3]));
  // r187 hashArray truncates to integers and gives these two arrays one hash.
  expect(hashFloats([7.125, 4])).not.toBe(hashFloats([7.875, 4]));
});
