import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { encodeFloat16, decodeFloat16 } from "../src/index.js";
it("round-trips IEEE binary16 patterns and rounds float samples to nearest even", () => {
  for (let bits = 0; bits < 65536; bits++) {
    const value = decodeFloat16(bits);
    if (Number.isNaN(value)) {
      expect(encodeFloat16(value) & 0x7fff).toBe(0x7e00);
    } else if (encodeFloat16(value) !== bits)
      throw Error("Failed half word " + bits);
  }
  expect(encodeFloat16(2 ** -25)).toBe(0);
  expect(encodeFloat16(1 + 2 ** -11)).toBe(0x3c00);
  expect(encodeFloat16(1e20)).toBe(0x7bff);
  expect(encodeFloat16(1e100)).toBe(0x7bff);
});

it("matches r187 DataUtils decoding for every binary16 bit pattern and encoding for all exactly representable finite values", () => {
  const decoded = new Float64Array(65536);
  for (let word = 0; word < 65536; word++) {
    const value = decodeFloat16(word);
    decoded[word] = Number.isNaN(value) ? NaN : value;
    // DataUtils.toHalfFloat also returns the original word for each finite value.
    if (Number.isFinite(value) && encodeFloat16(value) !== word)
      throw new Error("Encoded half word mismatch at " + word);
  }
  // Digest of all 65536 DataUtils.fromHalfFloat results as little-endian doubles.
  expect(createHash("sha256").update(decoded).digest("hex")).toBe(
    "ecc18b9b372011f0402dc5e75578328f4b1582c725748617e1451a3ccc7981a5",
  );
});
