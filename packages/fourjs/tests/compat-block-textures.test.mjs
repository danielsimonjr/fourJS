import { expect, it } from "vitest";
import { liveTextureCount } from "@fourjs/render";
import * as F from "../src/compat/three.js";
import { CompressedCubeTexture } from "../src/compat/webgpu.js";
import { DDSLoader } from "../src/compat/addons/loaders/DDSLoader.js";
import { KTXLoader } from "../src/compat/addons/loaders/KTXLoader.js";

const format = F.RGBA_S3TC_DXT1_Format;
function mips(index = 0, layers = 1) {
  return [8, 4].map((width, i) => ({
    width,
    height: width,
    data: new Uint8Array((i ? 8 : 32) * layers).fill(index + i),
  }));
}
function dds(cube = false) {
  const data = new Uint8Array(128 + 8 * (cube ? 6 : 1));
  const header = new DataView(data.buffer);
  for (const [byte, value] of [
    [0, 0x20534444],
    [4, 124],
    [76, 32],
    [16, 4],
    [12, 4],
    [80, 4],
    [112, cube ? 0xfe00 : 0],
  ])
    header.setUint32(byte, value, true);
  data.set(new TextEncoder().encode("DXT1"), 84);
  for (let i = 128; i < data.length; i++) data[i] = Math.floor((i - 128) / 8);
  return data.buffer;
}
function ktx() {
  const data = new Uint8Array(76);
  data.set([171, 75, 84, 88, 32, 49, 49, 187, 13, 10, 26, 10]);
  const v = new DataView(data.buffer);
  for (const [offset, value] of [
    [12, 0x04030201],
    [20, 1],
    [28, format],
    [32, 0x1908],
    [36, 4],
    [40, 4],
    [52, 1],
    [56, 1],
    [64, 8],
  ])
    v.setUint32(offset, value, true);
  return data.buffer;
}
const url = (buffer) =>
  "data:application/octet-stream;base64," +
  Buffer.from(buffer).toString("base64");

it("uses borrowed byte views for 2D levels, clone and in-place updates", () => {
  const before = liveTextureCount();
  const levels = mips();
  const map = new F.CompressedTexture(levels, 8, 8, format);
  map.colorSpace = F.SRGBColorSpace;
  const clone = map.clone();
  try {
    expect(map).toBeInstanceOf(F.Texture);
    expect(clone.mipmaps).not.toBe(map.mipmaps);
    expect(clone.native.levels[0]).toBe(levels[0].data);
    expect(map.native).toMatchObject({
      dimension: "2d",
      format: "bc1-rgba-unorm",
      colorSpace: "srgb",
    });
    const old = map.native.version;
    map.needsUpdate = true;
    expect(map.native.version).toBeGreaterThan(old);
    expect(() => map.toJSON()).toThrow(/source file/);
    map.mipmaps[1] = mips(3)[1];
    map.needsUpdate = true;
    expect(map.native.levels[1][0]).toBe(4);
    expect(clone.native.levels[1][0]).toBe(1);
  } finally {
    map.dispose();
    clone.dispose();
  }
  expect(liveTextureCount()).toBe(before);
});

it("packs all cube faces per mip and rejects a mismatched face before changing the upload", () => {
  const faces = Array.from({ length: 6 }, (_, i) => ({
    width: 8,
    height: 8,
    mipmaps: mips(i),
  }));
  const map = new CompressedCubeTexture(faces, format);
  const copy = map.clone();
  try {
    expect(copy).toBeInstanceOf(F.CompressedTexture);
    expect(copy.images).toBe(faces);
    expect(map.nativeCube).toBe(map.native);
    expect(map.native.levels[1].filter((_, i) => i % 8 === 0)).toEqual(
      Uint8Array.of(1, 2, 3, 4, 5, 6),
    );
    const previous = map.native.version;
    faces[5].mipmaps.pop();
    expect(() => {
      map.needsUpdate = true;
    }).toThrow(/matching/);
    expect(map.native.version).toBe(previous);
  } finally {
    copy.dispose();
    map.dispose();
  }
});

it("publishes sparse compressed layer revisions without altering a second consumer", () => {
  const map = new F.CompressedArrayTexture(mips(7, 3), 8, 8, 3, format);
  map.wrapR = F.MirroredRepeatWrapping;
  const copy = map.clone();
  try {
    const tex = map.native;
    const first = tex.version;
    expect(copy.wrapR).toBe(map.wrapR);
    map.addLayerUpdate(2);
    map.addLayerUpdate(2);
    map.needsUpdate = true;
    expect(tex.version).toBe(first + 1);
    expect(copy.layerUpdates.size).toBe(0);
    expect(() => map.addLayerUpdate(3)).toThrow();
    map.layerUpdates.add(-1);
    expect(() => {
      map.needsUpdate = true;
    }).toThrow();
    expect(tex.version).toBe(first + 1);
    map.clearLayerUpdates();
    map.needsUpdate = true;
    expect(tex.version).toBe(first + 2);
  } finally {
    map.dispose();
    copy.dispose();
  }
});

it("validates block extents, sampler flags, byte counts and bounds before GPU allocation", () => {
  const before = liveTextureCount();
  for (const changes of [
    { flipY: true },
    { generateMipmaps: true },
    { premultiplyAlpha: true },
    { mapping: F.CubeReflectionMapping },
    { format: F.RGBAFormat },
    { type: F.FloatType },
    { mipmaps: [] },
    { mipmaps: [{ width: 8, height: 8, data: new Uint8Array(31) }] },
  ]) {
    const map = Object.assign(
      new F.CompressedTexture(mips(), 8, 8, format),
      changes,
    );
    expect(() => map.native).toThrow();
  }
  expect(() => new F.CompressedTexture(mips(), 7, 8, format).native).toThrow(
    /alignment/,
  );
  expect(
    () => new F.CompressedArrayTexture(mips(), 8, 8, 3000000, format).native,
  ).toThrow(/64 MiB/);
  expect(liveTextureCount()).toBe(before);
});

it("reads DDS or KTX containers, including all faces of one cube", async () => {
  const loader = new F.CompressedTextureLoader();
  expect(new KTXLoader().parse(ktx()).mipmapCount).toBe(1);
  expect(new DDSLoader().parse(dds(true)).mipmaps).toHaveLength(6);
  expect(() => new KTXLoader().parse(dds())).toThrow();
  expect(() => new DDSLoader().parse(ktx())).toThrow();
  const map = await loader.loadAsync(url(dds(true)));
  const single = await loader.loadAsync(url(ktx()));
  try {
    expect(map.nativeCube.dimension).toBe("cube");
    expect(map.nativeCube.levels[0][40]).toBe(5);
    expect(single.native.dimension).toBe("2d");
    expect(single.minFilter).toBe(F.LinearFilter);
  } finally {
    map.dispose();
    single.dispose();
  }
});

it("returns the placeholder, waits for all six files and rejects malformed groups atomically", async () => {
  const loader = new DDSLoader();
  const urls = Array(6).fill(url(dds()));
  let placeholder;
  const map = await new Promise((resolve, reject) => {
    placeholder = loader.load(urls, resolve, undefined, reject);
  });
  try {
    expect(map).toBe(placeholder);
    expect(map.isCubeTexture).toBe(true);
    expect(map.native.levels[0]).toHaveLength(48);
  } finally {
    map.dispose();
  }
  await expect(loader.loadAsync(urls.slice(1))).rejects.toThrow(/six/);
  urls[1] = url(dds(true));
  await expect(loader.loadAsync(urls)).rejects.toThrow(/faces/);
  await expect(loader.loadAsync(url(dds().slice(0, 132)))).rejects.toThrow();
});
