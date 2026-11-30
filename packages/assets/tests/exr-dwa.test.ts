import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { encodeFloat16 } from "@fourjs/core";
import { createExrLoader } from "../src/exr.js";
import { decodeExrDwa } from "../src/exr-dwa.js";
import { exrPlanes } from "../src/exr-layout.js";

async function load(name: string, layer = "") {
  const file = readFileSync(
    new URL("./fixtures/exr/" + name + ".exr", import.meta.url),
  );
  return createExrLoader({ layer }).load(
    new Response(Uint8Array.from(file).buffer),
    name,
  );
}

describe("OpenEXR DWA reference files", () => {
  it.each(["dwaa", "dwab"])(
    "decodes every mixed %s color, float, alpha and layered luminance sample",
    async (mode) => {
      for (const layer of ["", "fog"]) {
        const image = await load(mode + "-mixed", layer),
          reference = await load(mode + "-reference", layer);
        expect(image.dataWindow).toEqual(reference.dataWindow);
        for (let i = 0; i < image.data.length; i++) {
          if (layer || i % 4 === 3)
            expect(image.data[i]).toBe(reference.data[i]);
          else {
            // SIMD IDCT paths can disagree in the last binary16 rounding before the nonlinear transfer.
            expect(Math.sign(image.data[i])).toBe(Math.sign(reference.data[i]));
            expect(
              Math.abs(
                encodeFloat16(image.data[i]) - encodeFloat16(reference.data[i]),
              ),
            ).toBeLessThanOrEqual(3);
          }
        }
      }
    },
  );
  it("reads perceptually linear tile edges without applying a second transfer", async () => {
    const a = await load("dwaa-tile"),
      b = await load("dwaa-tile-reference");
    for (let i = 0; i < a.data.length; i++)
      expect(
        Math.abs(encodeFloat16(a.data[i]) - encodeFloat16(b.data[i])),
      ).toBeLessThanOrEqual(2);
  });
  it("preserves a lossless channel classified as unknown in the DWA stream", async () => {
    const a = await load("dwab-unknown");
    for (let y = 0; y < a.height; y++)
      for (let x = 0; x < a.width; x++) {
        const v = 1 + x / 16 - y / 8,
          i = 4 * ((a.height - 1 - y) * a.width + x);
        expect([...a.data.subarray(i, i + 4)]).toEqual([v, v, v, 1]);
      }
  });
});

// An isolated constant 8×8 luminance block, encoded using standard deflate for
// AC and DC with the normal EXR byte-predictor applied to the DC half word.
function constantBlock(ac: number[] = [0xff00], version = 2, dc = 0x4900) {
  const words = Buffer.alloc(ac.length * 2);
  ac.forEach((word, i) => words.writeUInt16LE(word, i * 2));
  const encodedAc = deflateSync(words),
    encodedDc = deflateSync(
      Uint8Array.of(dc & 255, (dc >>> 8) - (dc & 255) + 128),
    );
  const rules =
    version === 2 ? Uint8Array.of(6, 0, 121, 0, 5, 1) : new Uint8Array();
  const counts = [
    version,
    0,
    0,
    encodedAc.length,
    encodedDc.length,
    0,
    0,
    0,
    ac.length,
    1,
    1,
  ];
  const header = Buffer.alloc(88);
  counts.forEach((n, i) => header.writeBigUInt64LE(BigInt(n), 8 * i));
  return Buffer.concat([header, rules, encodedAc, encodedDc]);
}
const channel = {
  name: "Y",
  type: 1,
  xSampling: 1,
  ySampling: 1,
  perceptuallyLinear: true,
  size: 2,
};
function decode(block: Uint8Array, budget = 65536, perceptuallyLinear = true) {
  return decodeExrDwa(
    block,
    exrPlanes(8, 8, 0, [channel]),
    [{ ...channel, perceptuallyLinear }],
    128,
    budget,
  );
}
it.each([0, 1, 2])(
  "decodes deflated AC and implicit or serialized rules for version %d",
  async (version) => {
    const result = await decode(constantBlock(undefined, version));
    // 0x4900 = 10, and a DC-only inverse transform divides by eight.
    expect([...new Uint16Array(result.buffer)]).toEqual(
      Array<number>(64).fill(encodeFloat16(1.25)),
    );
  },
);
it.each([0x8000, 0x7c00, 0xfc00, 0x7e00])(
  "maps signed zero and non-finite nonlinear half values to positive zero (%i)",
  async (bits) => {
    const raw = await decode(constantBlock(undefined, 2, bits), 65536, false);
    expect(new Uint16Array(raw.buffer).every((word) => word === 0)).toBe(true);
  },
);
it("bounds rule tables, run lengths, inflated dimensions and block counters", async () => {
  const source = constantBlock();
  await expect(decode(source.subarray(0, 80))).rejects.toThrow(/header/);
  for (const [offset, value] of [
    [0, 3],
    [8, 12],
    [16, 12],
    [64, 0],
    [72, 2],
    [80, 3],
  ]) {
    const b = Buffer.from(source);
    b.writeBigUInt64LE(BigInt(value), offset);
    await expect(decode(b)).rejects.toThrow(/DWA/);
  }
  const oversized = Buffer.from(source);
  oversized.writeBigUInt64LE(1n << 62n, 64);
  await expect(decode(oversized)).rejects.toThrow(/counter/);
  for (const [offset, value] of [
    [88, 1],
    [90, 0],
    [92, 12],
    [93, 3],
    [92, 68],
  ]) {
    const b = Buffer.from(source);
    b[offset] = value;
    await expect(decode(b)).rejects.toThrow(/DWA/);
  }
  await expect(decode(constantBlock([0xffff]))).rejects.toThrow(/AC run/);
  await expect(decode(constantBlock([1]))).rejects.toThrow(/Truncated.*AC/);
  await expect(decode(constantBlock([0xff00, 0xff00]))).rejects.toThrow(
    /Trailing.*AC/,
  );
  await expect(decode(source, 128)).rejects.toThrow(/byte limit/);
});
