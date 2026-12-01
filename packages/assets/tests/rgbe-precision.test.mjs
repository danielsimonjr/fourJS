import { readFileSync } from "node:fs";
import { FloatType, HalfFloatType } from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { expect, it } from "vitest";
import { createRgbeLoader } from "../src/rgbe.js";

it("matches both r187 Radiance sample representations across two real scanlines", () => {
  const buffer = Uint8Array.from(
    readFileSync(new URL("./fixtures/venice-sunset-rows.hdr", import.meta.url)),
  ).buffer;
  for (const [sampleType, type] of [
    ["float", FloatType],
    ["half", HalfFloatType],
  ]) {
    const reference = new HDRLoader().setDataType(type).parse(buffer);
    const asset = createRgbeLoader({ sampleType }).parse(buffer);
    expect(asset.data.constructor).toBe(reference.data.constructor);
    expect([asset.width, asset.height]).toEqual([
      reference.width,
      reference.height,
    ]);
    let largestDifference = 0;
    for (let y = 0; y < asset.height; y++)
      for (let i = 0; i < asset.width * 4; i++) {
        const actual = asset.data[y * asset.width * 4 + i];
        const expected =
          reference.data[(asset.height - 1 - y) * asset.width * 4 + i];
        largestDifference = Math.max(
          largestDifference,
          Math.abs(actual - expected),
        );
      }
    expect(largestDifference).toBeLessThanOrEqual(
      sampleType === "half" ? 1 : 0,
    );
  }
});

it("charges binary16 storage and RLE scratch at the selected precision and saturates high radiance", async () => {
  const header = new TextEncoder().encode(
    "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n",
  );
  const bytes = Uint8Array.from([
    ...header,
    2,
    2,
    0,
    8,
    136,
    255,
    136,
    0,
    136,
    0,
    136,
    255,
  ]).buffer;
  const loader = createRgbeLoader({
    sampleType: "half",
    maximumDecodedBytes: 96,
  });
  const actual = loader.parse(bytes);
  expect(actual.data).toEqual(
    Uint16Array.from(Array(8).fill([0x7bff, 0, 0, 0x3c00]).flat()),
  );
  expect((await loader.load(new Response(bytes), "sample.hdr")).data).toEqual(
    actual.data,
  );
  expect(() =>
    createRgbeLoader({ sampleType: "half", maximumDecodedBytes: 95 }).parse(
      bytes,
    ),
  ).toThrow(/maximumDecodedBytes/);
  expect(() => createRgbeLoader({ maximumBytes: 1 }).parse(bytes)).toThrow(
    /maximumBytes/,
  );
  expect(() => createRgbeLoader({ sampleType: "integer" })).toThrow(
    /sample type/,
  );
});
