import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  createKtx2BlockLoader,
  type Ktx2BlockOptions,
} from "../src/ktx2-block.js";
import { parseKtx2 } from "../src/ktx2.js";
const encoded = Uint8Array.from(
  readFileSync(
    new URL("./fixtures/ktx2-raw/array-cube-astc.ktx2", import.meta.url),
  ),
);
function load(options: Ktx2BlockOptions = {}, bytes = encoded) {
  return createKtx2BlockLoader(options).load(
    new Response(Uint8Array.from(bytes)),
    "block.ktx2",
  );
}
it("reads a ktx-parse zlib array cubemap into native ASTC texture levels", async () => {
  const asset = await load({
    layer: 1,
    face: 3,
    supportedFormats: ["astc-4x4-unorm"],
  });
  expect(asset).toMatchObject({
    width: 8,
    height: 8,
    colorSpace: "srgb",
    format: "astc-4x4-unorm",
    uvTransform: { repeat: [-1, -1], offset: [1, 1] },
  });
  expect(asset.levels.map((l) => l.length)).toEqual([64, 16]);
  for (const [level, bytes] of asset.levels.entries())
    for (let block = 0; block < bytes.length / 16; block++) {
      expect(Array.from(bytes.subarray(block * 16, block * 16 + 16))).toEqual([
        252,
        253,
        255,
        255,
        255,
        255,
        255,
        255,
        0,
        160,
        0,
        level * 255,
        0,
        block * 30,
        255,
        255,
      ]);
    }
});
it("maps native linear and sRGB Vulkan variants and both orientation axes", async () => {
  for (const [code, format, colorSpace] of [
    [145, "bc7-rgba-unorm", "linear"],
    [146, "bc7-rgba-unorm", "srgb"],
    [151, "etc2-rgba8unorm", "linear"],
    [152, "etc2-rgba8unorm", "srgb"],
    [157, "astc-4x4-unorm", "linear"],
  ] as const) {
    const bytes = encoded.slice(),
      view = new DataView(bytes.buffer);
    view.setUint32(12, code, true);
    const orientation = bytes.findIndex(
      (v, i) => v === 108 && bytes[i + 1] === 100 && bytes[i + 2] === 0,
    );
    bytes[orientation] = 114;
    bytes[orientation + 1] = 117;
    expect(await load({}, bytes)).toMatchObject({
      format,
      colorSpace,
      uvTransform: { repeat: [1, 1], offset: [0, 0] },
    });
  }
});
it("validates whole mip footprints, selections, advertised support and aggregate memory", async () => {
  for (const options of [
    { face: 6 },
    { layer: 2 },
    { maximumBytes: 8 },
    { supportedFormats: [] },
  ])
    await expect(load(options)).rejects.toThrow();
  expect(() => createKtx2BlockLoader({ maximumWorkingBytes: 0 })).toThrow();
  for (const [offset, value] of [
    [12, 99],
    [16, 4],
    [20, 6],
    [28, 8],
    [44, 1],
    [96, 3],
  ]) {
    const b = encoded.slice();
    new DataView(b.buffer).setUint32(offset, value, true);
    await expect(load({}, b)).rejects.toThrow();
  }
  const i = parseKtx2(encoded.buffer),
    max =
      encoded.length +
      64 +
      i.levels[0].byteLength +
      i.levels[0].uncompressedByteLength;
  await expect(load({ maximumWorkingBytes: max })).resolves.toHaveProperty(
    "levels",
  );
  await expect(load({ maximumWorkingBytes: max - 1 })).rejects.toThrow(
    /working byte/,
  );
});

it("addresses ASTC 6×6 whole blocks through 12×12, 6×6 and 3×3 mip levels", async () => {
  const file = Uint8Array.from(
    readFileSync(
      new URL("./fixtures/ktx2-raw/astc-6x6-mips.ktx2", import.meta.url),
    ),
  );
  const image = await load({}, file);
  expect(image.format).toBe("astc-6x6-unorm");
  expect(image.colorSpace).toBe("linear");
  expect(image.levels.map((l) => l.length)).toEqual([64, 16, 16]);
  expect(image.levels.map((l) => l[9])).toEqual([20, 21, 22]);
  expect(image.levels[0][3 * 16 + 8]).toBe(3);
});

it("preserves rectangular ASTC block payloads across a partial final mip", async () => {
  const file = Uint8Array.from(
    readFileSync(
      new URL("./fixtures/ktx2-raw/astc-6x6-mips.ktx2", import.meta.url),
    ),
  );
  const header = new DataView(file.buffer);
  header.setUint32(12, 159, true); // VK_FORMAT_ASTC_5x4_UNORM_BLOCK
  header.setUint32(20, 10, true);
  header.setUint32(24, 8, true);
  const dfd = header.getUint32(48, true);
  file[dfd + 16] = 4;
  file[dfd + 17] = 3;
  const image = await load({}, file);
  expect(image.format).toBe("astc-5x4-unorm");
  expect(image.levels.map((bytes) => bytes.length)).toEqual([64, 16, 16]);
});
