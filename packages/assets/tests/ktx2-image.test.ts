import { readFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  createKtx2ImageLoader,
  type Ktx2ImageOptions,
} from "../src/ktx2-image.js";
import { exportKtx2 } from "../src/ktx2-export.js";
const fixture = (name: string) =>
  Uint8Array.from(
    readFileSync(
      new URL("./fixtures/ktx2-raw/" + name + ".ktx2", import.meta.url),
    ),
  );
const load = (bytes: Uint8Array, options?: Ktx2ImageOptions) =>
  createKtx2ImageLoader(options).load(
    new Response(Uint8Array.from(bytes)),
    "image.ktx2",
  );

it("reads an r187 RG half-float volume and normalizes the default row orientation", async () => {
  const image = await load(fixture("rg16f-volume"));
  expect([image.width, image.height, image.depth, image.channels]).toEqual([
    2, 2, 2, 2,
  ]);
  expect(image.data).toEqual(
    Uint16Array.from(
      [4, 5, 6, 7, 0, 1, 2, 3, 12, 13, 14, 15, 8, 9, 10, 11],
      (n) => 0x3c00 + n,
    ),
  );
});
it("selects both mip levels, cube face and array layer from Khronos-layout compressed data", async () => {
  const bytes = fixture("array-cube-zlib");
  expect((await load(bytes, { layer: 1, face: 2 })).data).toEqual(
    Uint8Array.of(33, 32, 35, 34),
  );
  expect((await load(bytes, { layer: 1, face: 5, level: 1 })).data).toEqual(
    Uint8Array.of(111),
  );
});
it("reads Zstandard volume layers with reversed X and Z axes", async () => {
  const bytes = fixture("rg16f-volume-zstd");
  const image = await load(bytes, {
    decompressZstd: (src) => zstdDecompressSync(src),
  });
  expect(image.data).toEqual(
    Uint16Array.from(
      [10, 11, 8, 9, 14, 15, 12, 13, 2, 3, 0, 1, 6, 7, 4, 5],
      (n) => 0x3c00 + n,
    ),
  );
  await expect(
    load(bytes, { decompressZstd: () => new Uint8Array(0) }),
  ).rejects.toThrow(/inflated/);
});
it("retains each raw export storage class, channel width and transfer function", async () => {
  for (const channels of [1, 2, 4] as const)
    for (const ArrayType of [Uint8Array, Uint16Array, Float32Array])
      for (const colorSpace of ["srgb", "linear", "none"] as const) {
        if (colorSpace === "srgb" && ArrayType !== Uint8Array) continue;
        const data = new ArrayType(channels * 6);
        for (let i = 0; i < data.length; i++) data[i] = i * 3.25;
        const img = await load(
          exportKtx2({ width: 3, height: 2, data, channels, colorSpace }),
        );
        expect(img.data).toEqual(data);
        expect(img.colorSpace).toBe(colorSpace);
        expect(img.channels).toBe(channels);
      }
});
it("decodes normalized and packed Vulkan HDR texels including subnormals and infinity", async () => {
  function raw(
    code: number,
    data: Uint16Array | Float32Array,
    channels: 1 | 4,
  ) {
    const b = exportKtx2({ width: 1, height: 1, data, channels }),
      v = new DataView(b.buffer);
    v.setUint32(12, code, true);
    return b;
  }
  const n = await load(raw(91, Uint16Array.of(0, 32768, 65535, 65535), 4));
  expect(n.data).toEqual(Float32Array.of(0, 32768 / 65535, 1, 1));
  const packed = (code: number, value: number) =>
    load(raw(code, new Float32Array(Uint32Array.of(value).buffer), 1));
  expect(
    (await packed(123, (16 << 27) | (256 << 18) | (32 << 9) | 128)).data,
  ).toEqual(Float32Array.of(0.5, 0.125, 1, 1));
  expect((await packed(122, (31 << 27) | ((15 << 6) << 11) | 1)).data).toEqual(
    Float32Array.of(2 ** -20, 1, Infinity, 1),
  );
  expect((await packed(122, (31 << 6) | 1)).data[0]).toBeNaN();
});
it("checks dimensions, declared sizes, selection, orientations and budgets", async () => {
  const source = fixture("rg16f-volume");
  for (const [offset, val] of [
    [12, 0],
    [16, 1],
    [32, 2],
    [92, 2],
    [96, 12],
  ]) {
    const b = source.slice();
    new DataView(b.buffer).setUint32(offset, val, true);
    await expect(load(b)).rejects.toThrow();
  }
  for (const options of [
    { face: 1 },
    { layer: 1 },
    { level: 1 },
    { maximumBytes: 2 },
    { maximumWorkingBytes: source.length + 1 },
  ])
    await expect(load(source, options)).rejects.toThrow();
  expect(() => createKtx2ImageLoader({ face: -1 })).toThrow();
  const s = exportKtx2({
    width: 1,
    height: 1,
    channels: 1,
    data: Uint8Array.of(2),
  });
  s[
    new DataView(s.buffer).getUint32(56, true) + 4 + "KTXorientation".length + 1
  ] = 65;
  await expect(load(s)).rejects.toThrow(/orientation/);
});

it("accounts for each whole mip once and limits inflation to its exact declared size", async () => {
  const b = fixture("array-cube-zlib"),
    view = new DataView(b.buffer);
  const expectedBudget =
    b.length + 48 + Number(view.getBigUint64(88, true)) + 4;
  expect(
    (await load(b, { maximumWorkingBytes: expectedBudget, face: 2 })).data,
  ).toEqual(Uint8Array.of(9, 8, 11, 10));
  await expect(
    load(b, { maximumWorkingBytes: expectedBudget - 1 }),
  ).rejects.toThrow(/working byte limit/);
  for (const layers of [1, 3]) {
    const bad = b.slice(),
      v = new DataView(bad.buffer);
    v.setUint32(32, layers, true);
    v.setBigUint64(96, BigInt(layers * 24), true);
    await expect(load(bad)).rejects.toThrow(/inflated level/);
  }
});

it("expands BC3 block edge texels and alpha from a selected layer without a GPU", async () => {
  const source = fixture("bc3-boundary-array");
  for (const [layer, alpha] of [
    [0, 64],
    [1, 128],
  ]) {
    const a = await load(source, { layer });
    const row = [
      ...Array.from({ length: 4 }, () => [255, 0, 0, alpha]).flat(),
      0,
      255,
      0,
      alpha + 32,
    ];
    expect(a.data).toEqual(Uint8Array.from([...row, ...row, ...row]));
  }
  const budget = source.length + 60 + 60;
  await expect(
    load(source, { maximumWorkingBytes: budget - 1 }),
  ).rejects.toThrow(/working byte/);
});
it("preserves opaque black in BC1 RGB, cutout alpha in BC1 RGBA and explicit BC2 alpha", async () => {
  const image = fixture("bc3-boundary-array"),
    sourceInfo = (await load(image)).info;
  for (const code of [131, 132, 133, 134, 135, 136]) {
    const b = image.slice(),
      v = new DataView(b.buffer),
      size = code < 135 ? 8 : 16;
    v.setUint32(12, code, true);
    v.setUint32(20, 4, true);
    v.setUint32(24, 4, true);
    v.setUint32(32, 0, true);
    v.setBigUint64(88, BigInt(size), true);
    v.setBigUint64(96, BigInt(size), true);
    const at = sourceInfo.levels[0].byteOffset;
    b.fill(0, at, at + size);
    if (size === 8) b.fill(255, at + 4, at + 8);
    else b.fill(0x88, at, at + 8);
    const a = await load(b);
    expect([...a.data.subarray(0, 4)]).toEqual([
      0,
      0,
      0,
      code <= 132 ? 255 : code <= 134 ? 0 : 136,
    ]);
    expect(a.colorSpace).toBe(code % 2 === 0 ? "srgb" : "linear");
  }
});

it("refuses an oversized orientation value instead of expanding it into call arguments", async () => {
  const s = exportKtx2({
    width: 1,
    height: 1,
    channels: 1,
    data: Uint8Array.of(2),
  });
  const view = new DataView(s.buffer),
    entry = view.getUint32(56, true),
    value = entry + 4 + "KTXorientation".length + 1,
    extra = 400_000;
  const grown = new Uint8Array(s.length + extra);
  grown.set(s.subarray(0, value));
  grown.fill(65, value, value + extra);
  grown.set(s.subarray(value), value + extra);
  const out = new DataView(grown.buffer);
  out.setUint32(entry, view.getUint32(entry, true) + extra, true);
  out.setUint32(60, view.getUint32(60, true) + extra, true);
  out.setBigUint64(80, view.getBigUint64(80, true) + BigInt(extra), true);
  await expect(load(grown)).rejects.toMatchObject({
    code: "UNTRUSTED_INPUT_REJECTED",
  });
});
