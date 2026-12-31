import { expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { exportRgbe, parseKtx2 } from "@fourjs/assets";
import { encodeFloat16 } from "@fourjs/render";
import * as F from "../src/compat/webgpu.js";
import { EXRLoader } from "../src/compat/addons/loaders/EXRLoader.js";
import { HDRLoader } from "../src/compat/addons/loaders/HDRLoader.js";
import { RGBELoader } from "../src/compat/addons/loaders/RGBELoader.js";
import { HDRCubeTextureLoader } from "../src/compat/addons/loaders/HDRCubeTextureLoader.js";
import { TIFFLoader } from "../src/compat/addons/loaders/TIFFLoader.js";
import { TGALoader } from "../src/compat/addons/loaders/TGALoader.js";
import {
  EXRExporter,
  NO_COMPRESSION,
  RLE_COMPRESSION,
  ZIPS_COMPRESSION,
  ZIP_COMPRESSION,
  PIZ_COMPRESSION,
} from "../src/compat/addons/exporters/EXRExporter.js";
import { KTX2Exporter } from "../src/compat/addons/exporters/KTX2Exporter.js";

const values = new Float32Array([
  2, 0.5, 0, 1, 0.25, 4, 0, 1, 1, 0, 2, 1, 8, 0, 0, 1,
]);
const dataUrl = (bytes) =>
  "data:application/octet-stream;base64," +
  Buffer.from(bytes).toString("base64");
const encoded = exportRgbe({
  width: 2,
  height: 2,
  data: values,
  exposure: 1.5,
  gamma: 2,
});
const rgba16 = Uint16Array.from(values, encodeFloat16);

it("loads Radiance into a previously bound map, preserving precision and header values", async () => {
  const loader = new HDRLoader();
  expect(loader.parse(encoded.buffer)).toMatchObject({
    width: 2,
    height: 2,
    gamma: 2,
    exposure: 1.5,
    type: F.HalfFloatType,
  });
  const raw = new RGBELoader().setDataType(F.FloatType).parse(encoded.buffer);
  expect(raw.data).toBeInstanceOf(Float32Array);
  expect(raw.data[12]).toBeCloseTo(8, 1);
  let texture;
  const done = new Promise((resolve, reject) => {
    texture = loader.load(dataUrl(encoded), resolve, undefined, reject);
  });
  const binding = texture.native;
  expect(await done).toBe(texture);
  expect(binding).toBe(texture.native);
  expect(binding.format).toBe("rgba16float");
  expect(texture.image.data).toBeInstanceOf(Uint16Array);
  expect(texture.image.data.length).toBe(16);
  expect(() => loader.setDataType(F.UnsignedByteType)).toThrow();
  expect(() => loader.parse(new ArrayBuffer(5))).toThrow();
  texture.dispose();
});

it("publishes six matching radiance faces, rejects an incomplete or mismatched group", async () => {
  const loader = new HDRCubeTextureLoader().setDataType(F.FloatType);
  const urls = Array(6).fill(dataUrl(encoded));
  let cube;
  const ready = new Promise((resolve, reject) => {
    cube = loader.load(urls, resolve, undefined, reject);
  });
  const pending = cube.native;
  expect(pending.format).toBe("rgba16float");
  expect(await ready).toBe(cube);
  expect(cube.native).toBe(pending);
  expect(cube.native.format).toBe("rgba16float");
  expect(cube.native.dimension).toBe("cube");
  expect(cube.native.data.byteLength).toBe(6 * 4 * 8);
  expect(cube.images[0].data).toBeInstanceOf(Float32Array);
  cube.dispose();
  await expect(loader.loadAsync([])).rejects.toThrow(/six/);
  const other = dataUrl(
    exportRgbe({ width: 1, height: 1, data: values.slice(0, 4) }),
  );
  await expect(loader.loadAsync([other, ...urls.slice(1)])).rejects.toThrow(
    /matching/,
  );
});

it.each([
  NO_COMPRESSION,
  RLE_COMPRESSION,
  ZIPS_COMPRESSION,
  ZIP_COMPRESSION,
  PIZ_COMPRESSION,
])("round-trips HDR rows through EXR compression %i", async (compression) => {
  const texture = new F.DataTexture(values, 2, 2, F.RGBAFormat, F.FloatType);
  const packed = await new EXRExporter().parse(texture, {
    type: F.FloatType,
    compression,
  });
  expect(
    (await new EXRLoader().setDataType(F.FloatType).parse(packed.buffer)).data,
  ).toEqual(values);
  const loaded = await new EXRLoader().setPart(0).loadAsync(dataUrl(packed));
  expect(loaded.image.data).toEqual(rgba16);
  expect(loaded.native.format).toBe("rgba16float");
  loaded.dispose();
  texture.dispose();
});

it("preserves single and dual channels on the CPU and expands them for rendering", async () => {
  const map = new F.DataTexture(rgba16, 2, 2, F.RGBAFormat, F.HalfFloatType);
  map.flipY = true;
  const encoded = await new EXRExporter().parse(map);
  for (const [format, n] of [
    [F.RedFormat, 1],
    [F.RGFormat, 2],
  ]) {
    const exr = new EXRLoader().setOutputFormat(format);
    const output = await exr.loadAsync(dataUrl(encoded));
    expect(output.image.data).toHaveLength(4 * n);
    expect(output.image.data[0]).toBe(encodeFloat16(1));
    const samples = new Uint16Array(output.native.data.buffer);
    expect(samples).toHaveLength(16);
    expect(samples[3]).toBe(encodeFloat16(1));
    expect(samples[2]).toBe(0);
    output.dispose();
  }
  const decoder = new EXRLoader();
  expect(() => decoder.setOutputFormat(-1)).toThrow();
  expect(() => decoder.setPart(-1)).toThrow();
  await expect(decoder.setPart(2).parse(encoded.buffer)).rejects.toThrow();
  expect(map.image.data).toEqual(rgba16);
  await expect(
    new EXRExporter().parse(map, { compression: 8 }),
  ).rejects.toThrow(/compression/);
  map.dispose();
});

it("writes KTX2 descriptors for volumes, partial views and float target readback", async () => {
  const writer = new KTX2Exporter();
  const data = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const volume = new F.Data3DTexture(data, 1, 1, 2);
  const info = parseKtx2((await writer.parse(volume)).buffer);
  expect(info.depth).toBe(2);
  const tex = new F.DataTexture(data.subarray(4), 1, 1);
  tex.colorSpace = F.SRGBColorSpace;
  tex.flipY = true;
  const bytes = await writer.parse(tex);
  expect(bytes.slice(-4)).toEqual(data.slice(-4));
  expect(parseKtx2(bytes.buffer).vkFormat).toBe(43);
  await expect(new EXRExporter().parse(tex)).rejects.toThrow(/floating-point/);
  const target = new F.RenderTarget(2, 2, { type: F.HalfFloatType });
  const reader = { readRenderTargetPixelsAsync: async () => rgba16 };
  expect(parseKtx2((await writer.parse(reader, target)).buffer).vkFormat).toBe(
    97,
  );
  const packed = await new EXRExporter().parse(reader, target);
  expect((await new EXRLoader().parse(packed.buffer)).data).toEqual(rgba16);
  target.dispose();
  await expect(writer.parse(reader, target)).rejects.toThrow(/live/);
  tex.dispose();
  volume.dispose();
});

it("decodes Targa and TIFF from local bytes", async () => {
  const tga = new Uint8Array(21);
  tga[2] = 2;
  tga[12] = tga[14] = 1;
  tga[16] = 24;
  tga.set([5, 7, 11], 18);
  const tex = await new TGALoader().loadAsync(dataUrl(tga));
  expect(tex.image.data).toEqual(Uint8Array.from([11, 7, 5, 255]));
  tex.dispose();
  const fixture = await readFile(
    new URL("../../assets/tests/fixtures/tiff/deflate.tif", import.meta.url),
  );
  const image = await new TIFFLoader().parse(Uint8Array.from(fixture).buffer);
  expect([image.width, image.height, image.data.length]).toEqual([
    43,
    31,
    43 * 31 * 4,
  ]);
  await expect(new TGALoader().parse(new ArrayBuffer(5))).rejects.toThrow();
});

it("refuses incompatible float layouts before allocating native pixels", () => {
  const bad = new F.DataTexture(rgba16, 2, 2, F.RGBAFormat, F.FloatType);
  expect(() => bad.validate()).toThrow(/layout/);
  bad.type = F.HalfFloatType;
  bad.colorSpace = F.SRGBColorSpace;
  expect(() => bad.validate()).toThrow(/linear/);
  expect(() =>
    new F.DataTexture(null, 16384, 16384, F.RGBAFormat, F.FloatType).validate(),
  ).toThrow(/64 MiB/);
  const data = new F.DataTexture(values, 2, 2, F.RGBAFormat, F.FloatType);
  expect(data.native.format).toBe("rgba32float");
  expect(data.source.toJSON().url).toMatchObject({
    type: "Float32Array",
    fourJSFormat: "rgba32float",
  });
  data.dispose();
});

it("rejects late data after a placeholder is disposed", async () => {
  let texture;
  const ready = new Promise((resolve, reject) => {
    texture = new HDRLoader().load(
      dataUrl(encoded),
      resolve,
      undefined,
      reject,
    );
  });
  const original = texture.image;
  texture.dispose();
  await expect(ready).rejects.toThrow(/disposed/);
  expect(texture.image).toBe(original);
  expect(texture.image.data).toBeNull();
});

it("isolates concurrent radiance and OpenEXR decoder settings", async () => {
  const hdr = new HDRLoader();
  const first = hdr.setDataType(F.FloatType).loadAsync(dataUrl(encoded));
  const next = hdr.setDataType(F.HalfFloatType).loadAsync(dataUrl(encoded));
  const source = new F.DataTexture(values, 2, 2, F.RGBAFormat, F.FloatType);
  const image = dataUrl(await new EXRExporter().parse(source));
  const exr = new EXRLoader();
  const single = exr.setOutputFormat(F.RedFormat).loadAsync(image);
  const pair = exr
    .setOutputFormat(F.RGFormat)
    .setDataType(F.FloatType)
    .loadAsync(image);
  exr.setPart(8);
  const textures = await Promise.all([first, next, single, pair]);
  expect(
    textures.map((t) => [t.image.data.constructor, t.image.data.length]),
  ).toEqual([
    [Float32Array, 16],
    [Uint16Array, 16],
    [Uint16Array, 4],
    [Float32Array, 8],
  ]);
  for (const texture of [...textures, source]) texture.dispose();
});
