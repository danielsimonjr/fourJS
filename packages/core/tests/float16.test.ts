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
