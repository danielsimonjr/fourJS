import { expect, it } from "vitest";
import { exportExr, exportRgbe } from "@fourjs/assets";
import {
  Texture as NativeTexture,
  encodeFloat16,
  float16Words,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import { panoramaFaces } from "../src/three-environment.js";
import * as F from "../src/compat/three.js";
import { EXRLoader } from "../src/compat/addons/loaders/EXRLoader.js";
import { HDRLoader } from "../src/compat/addons/loaders/HDRLoader.js";

const memory = () => [liveTextureCount(), textureMemoryBytes()];
const url = (bytes) =>
  "data:application/octet-stream;base64," +
  Buffer.from(bytes).toString("base64");

it("interpolates EXR highlights before narrowing to a renderable environment cube", async () => {
  const before = memory();
  const data = Float32Array.of(120000.25, -2, 4, 1, 0, 3, 1, 1);
  const encoded = await exportExr(
    { width: 2, height: 1, data },
    { sampleType: "float", compression: "none" },
  );
  const map = await new EXRLoader()
    .setDataType(F.FloatType)
    .loadAsync(url(encoded));
  map.mapping = F.EquirectangularReflectionMapping;
  expect(map.native.format).toBe("rgba32float");
  // +X lies halfway between the two pixels. Quantizing the first one
  // before interpolation would clip its red channel to 65504.
  const midpoint = Float32Array.of(60000.125, 0.5, 2.5, 1);
  expect(panoramaFaces(map.native).data.slice(0, 4)).toEqual(midpoint);
  const half = Uint16Array.from(midpoint, encodeFloat16);
  const cube = map.nativeCube;
  expect(cube.format).toBe("rgba16float");
  expect(float16Words(cube.data).slice(0, 4)).toEqual(half);
  const capture = new F.WebGLCubeRenderTarget(1, { type: F.HalfFloatType });
  capture.fromEquirectangularTexture({}, map);
  expect(capture.readFace(0, 0, 1, 1)).toEqual(half);
  expect(map.image.data).toEqual(data);
  map.image.data[0] = 4;
  map.needsUpdate = true;
  expect(cube.disposed).toBe(true);
  expect(float16Words(map.nativeCube.data)[0]).toBe(encodeFloat16(2));
  expect(capture.readFace(0, 0, 1, 1)).toEqual(half);
  map.dispose();
  capture.dispose();
  expect(memory()).toEqual(before);
});

it("projects sliced native RGBA32F panoramas without reading adjacent bytes", () => {
  const data = Float32Array.of(0.1, 0.2, 3, 1, 0.3, 0.4, 4, 1);
  for (const offset of [1, 4]) {
    const storage = new Uint8Array(data.byteLength + 8).fill(255);
    storage.set(new Uint8Array(data.buffer), offset);
    const source = new NativeTexture({
      width: 1,
      height: 2,
      format: "rgba32float",
      data: storage.subarray(offset, offset + data.byteLength),
      filter: "nearest",
    });
    const faces = panoramaFaces(source, 1);
    expect(faces.data.slice(8, 12)).toEqual(data.slice(4)); // +Y
    expect(faces.data.slice(12, 16)).toEqual(data.slice(0, 4)); // -Y
    source.dispose();
  }
});

it(
  "uses loaded RGBE float pixels in PMREM and leaves the last valid result intact on failure",
  { timeout: 30000 },
  async () => {
    const before = memory();
    const data = Float32Array.of(8, 0.5, 1, 1, 8, 0.5, 1, 1);
    const source = await new HDRLoader()
      .setDataType(F.FloatType)
      .loadAsync(url(exportRgbe({ width: 2, height: 1, data })));
    const generator = new F.PMREMGenerator({});
    const target = generator.fromEquirectangular(source);
    const cube = target.texture.nativeCube;
    const expected = Uint16Array.from(
      source.image.data.slice(0, 3),
      encodeFloat16,
    );
    for (const pixels of [cube.data, ...cube.radianceMips])
      expect(float16Words(pixels).slice(0, 3)).toEqual(expected);
    const version = cube.version;
    source.image.data[0] = NaN;
    source.needsUpdate = true;
    expect(() => generator.fromEquirectangular(source, target)).toThrow(
      /finite/,
    );
    expect(cube.version).toBe(version);
    expect(float16Words(cube.data).slice(0, 3)).toEqual(expected);
    source.dispose();
    target.dispose();
    generator.dispose();
    expect(memory()).toEqual(before);
  },
);

it("rejects missing, oversized, and incompatible input before projecting it", () => {
  const generator = new F.PMREMGenerator({});
  const large = new F.DataTexture(null, 4096, 2048, F.RGBAFormat, F.FloatType);
  expect(() => generator.fromEquirectangular(large)).toThrow(/64 MiB/);
  const narrow = new NativeTexture({
    width: 1,
    height: 1,
    format: "r8unorm",
    data: Uint8Array.of(1),
  });
  expect(() => panoramaFaces(narrow)).toThrow(/RGBA/);
  const empty = new NativeTexture({
    width: 1,
    height: 1,
    format: "rgba32float",
  });
  expect(() => panoramaFaces(empty)).toThrow(/readable/);
  expect(() => generator.fromEquirectangular(empty)).toThrow(/readable/);
  for (const resource of [narrow, empty, large, generator]) resource.dispose();
});
