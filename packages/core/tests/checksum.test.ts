import { describe, expect, it } from "vitest";
import { CHECKSUM_SEED, appendChecksumFloat } from "../src/index.js";

describe("§33 numeric checksum", () => {
  // Known answers computed independently with FNV-1a on Python struct.pack("<q", index).
  // The last pair are the largest magnitudes that still round to safe grid indices.
  it.each([
    [0, 2615243109],
    [-0, 2615243109],
    [5e-7, 1048580676],
    [-5e-7, 2615243109],
    [1.5e-6, 1453600679],
    [-1.5e-6, 1823345245],
    [4294.967296, 1270166100],
    [4294.967297, 2393657685],
    [-4294.967296, 3025216001],
    [-4294.967297, 3847648588],
    [9007199254.74099, 3279417617],
    [-9007199254.74099, 458498278],
  ])("encodes %s in little-endian word order", (value, expected) => {
    expect(appendChecksumFloat(CHECKSUM_SEED, value)).toBe(expected);
  });

  it("continues from the preceding uint32 digest", () => {
    expect(CHECKSUM_SEED).toBe(2166136261);
    const first = appendChecksumFloat(CHECKSUM_SEED, 1.5);
    expect(appendChecksumFloat(first, -2.25)).toBe(4216389416);
  });

  it.each([
    NaN,
    Infinity,
    -Infinity,
    9007199254.740992,
    -9007199254.740992,
    Number.MAX_VALUE,
    -Number.MAX_VALUE,
  ])("rejects %s before converting to integer words", (value) => {
    expect(() => appendChecksumFloat(CHECKSUM_SEED, value)).toThrow(RangeError);
  });
});
