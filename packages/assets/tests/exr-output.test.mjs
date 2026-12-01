import { readFileSync } from "node:fs";
import {
  FloatType,
  HalfFloatType,
  RedFormat,
  RGFormat,
  RGBAFormat,
} from "three";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import { encodeFloat16 } from "@fourjs/core";
import { expect, it } from "vitest";
import { createExrLoader, exportExr } from "../src/exr.js";

const fixtures = (name) =>
  Uint8Array.from(
    readFileSync(new URL("./fixtures/exr/" + name + ".exr", import.meta.url)),
  ).buffer;
const layouts = [
  ["r", RedFormat, 1],
  ["rg", RGFormat, 2],
  ["rgba", RGBAFormat, 4],
];
it("matches every r187 channel in all six EXR output layouts from float32 and binary16 ZIP files", async () => {
  const width = 5,
    height = 3,
    data = Float32Array.from(
      { length: width * height * 4 },
      (_, i) => (i - 9) * 0.125,
    );
  for (const encoded of ["float", "half"]) {
    const buffer = await exportExr(
      { width, height, data },
      { sampleType: encoded, compression: "zip" },
    );
    for (const [outputFormat, format, count] of layouts) {
      for (const [sampleType, type] of [
        ["float", FloatType],
        ["half", HalfFloatType],
      ]) {
        const reference = new EXRLoader()
          .setDataType(type)
          .setOutputFormat(format)
          .parse(buffer);
        const native = await createExrLoader({
          sampleType,
          outputFormat,
        }).parse(buffer);
        expect([native.width, native.height, native.channels]).toEqual([
          reference.width,
          reference.height,
          count,
        ]);
        expect(native.data).toEqual(reference.data);
      }
    }
  }
});

it("preserves channel sampling and deep compositing when choosing compact output and always reconstructs full luminance/chroma", async () => {
  for (const [name, layer] of [
    ["gray-phase", ""],
    ["layer-y", "beauty"],
    ["deep-raw", ""],
    ["yca-raw", ""],
    ["deep-chroma", "beauty"],
  ]) {
    const bytes = fixtures(name);
    const full = await createExrLoader({ layer }).parse(bytes);
    for (const [outputFormat, , size] of layouts) {
      const count = name === "yca-raw" || name === "deep-chroma" ? 4 : size;
      for (const sampleType of ["float", "half"]) {
        const compact = await createExrLoader({
          layer,
          outputFormat,
          sampleType,
        }).parse(bytes);
        const expected = full.data.filter((_, i) => i % 4 < count);
        expect(compact.channels).toBe(count);
        expect(compact.data).toEqual(
          sampleType === "half"
            ? Uint16Array.from(expected, encodeFloat16)
            : expected,
        );
      }
    }
  }
});

it("decodes a scalar half plane within its own allocation budget and refuses invalid input sizes or choices", async () => {
  const width = 256,
    height = 2;
  const buffer = await exportExr(
    { width, height, data: new Float32Array(width * height * 4) },
    { compression: "none", sampleType: "float" },
  );
  const native = await createExrLoader({
    outputFormat: "r",
    sampleType: "half",
    maximumDecodedBytes: 3000,
  }).load(new Response(buffer), "scalar.exr");
  expect(native.data.byteLength).toBe(width * height * 2);
  await expect(
    createExrLoader({ maximumDecodedBytes: 3000 }).parse(buffer),
  ).rejects.toThrow(/byte limit/);
  await expect(
    createExrLoader({ maximumBytes: 1 }).parse(buffer),
  ).rejects.toThrow(/byte limit/);
  expect(() => createExrLoader({ sampleType: "integer" })).toThrow(
    /sample type/,
  );
  expect(() => createExrLoader({ outputFormat: "rgb" })).toThrow(
    /output format/,
  );
});
