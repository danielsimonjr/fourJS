import { runInNewContext } from "node:vm";
import {
  DataTexture,
  FloatType,
  HalfFloatType,
  LinearSRGBColorSpace,
  NoColorSpace,
  RedFormat,
  RGFormat,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from "three";
import { KTX2Exporter } from "three/addons/exporters/KTX2Exporter.js";
import { read } from "three/addons/libs/ktx-parse.module.js";
import { expect, it } from "vitest";
import { exportKtx2 } from "../src/index.js";

it("matches r187 format descriptors and level bytes across supported 2D data textures", async () => {
  for (const [channels, format] of [
    [1, RedFormat],
    [2, RGFormat],
    [4, RGBAFormat],
  ]) {
    for (const [ArrayType, type] of [
      [Uint8Array, UnsignedByteType],
      [Uint16Array, HalfFloatType],
      [Float32Array, FloatType],
    ]) {
      const data = ArrayType.from({ length: 4 * channels }, (_, i) => i);
      for (const [colorSpace, transfer] of [
        ["linear", LinearSRGBColorSpace],
        ["none", NoColorSpace],
        ["srgb", SRGBColorSpace],
      ]) {
        if (type !== UnsignedByteType && colorSpace === "srgb") continue;
        const texture = new DataTexture(data, 2, 2, format, type);
        texture.colorSpace = transfer;
        const actual = read(
          exportKtx2({ width: 2, height: 2, channels, data, colorSpace }),
        );
        const reference = read(await new KTX2Exporter().parse(texture));
        expect(actual.vkFormat).toBe(reference.vkFormat);
        expect(actual.dataFormatDescriptor).toEqual(
          reference.dataFormatDescriptor,
        );
        expect(actual.levels).toEqual(reference.levels);
        texture.dispose();
      }
    }
  }
});

it("rejects component types and color spaces that cannot be represented by the writer", () => {
  const input = { width: 1, height: 1, channels: 1, data: new Uint8Array(1) };
  for (const data of [
    new Int8Array(1),
    new Uint32Array(1),
    new Float64Array(1),
    [1],
  ])
    expect(() => exportKtx2({ ...input, data })).toThrow(/texels/);
  expect(() => exportKtx2({ ...input, colorSpace: "display-p3" })).toThrow(
    /color space/,
  );
});

it("preserves typed texels created in another realm", () => {
  const file = exportKtx2({
    width: 1,
    height: 1,
    channels: 1,
    data: runInNewContext("Float32Array.of(3.5)"),
  });
  expect(read(file).vkFormat).toBe(100);
});
