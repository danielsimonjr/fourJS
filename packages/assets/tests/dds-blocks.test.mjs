import { CompressedTextureLoader } from "three";
import { expect, it, vi } from "vitest";
import { DDSLoader } from "three/addons/loaders/DDSLoader.js";
import { RGB_BPTC_SIGNED_Format, RGB_BPTC_UNSIGNED_Format } from "three";
import { Texture } from "@fourjs/render";
import { createDdsBlockLoader } from "../src/index.js";

function dds(code, dxgi, cube) {
  const dx10 = code === "DX10",
    start = dx10 ? 148 : 128,
    faces = cube ? 6 : 1;
  const blockBytes = ["DXT1", "ETC1"].includes(code) ? 8 : 16;
  const bytes = new Uint8Array(start + faces * 6 * blockBytes);
  const view = new DataView(bytes.buffer);
  for (const [o, v] of [
    [0, 0x20534444],
    [4, 124],
    [8, 0x20000],
    [12, 8],
    [16, 8],
    [28, 3],
    [76, 32],
    [80, 4],
    [112, cube ? 0xfe00 : 0],
  ])
    view.setUint32(o, v, true);
  bytes.set(new TextEncoder().encode(code), 84);
  if (dx10)
    for (const [o, v] of [
      [128, dxgi],
      [132, 3],
      [136, cube ? 4 : 0],
      [140, 1],
    ])
      view.setUint32(o, v, true);
  for (let i = start; i < bytes.length; i++)
    bytes[i] = (i * 13 + Math.floor(i / 16)) % 256;
  return bytes.buffer;
}
it.each([
  ["DXT1", 0, "bc1-rgba-unorm"],
  ["DXT3", 0, "bc2-rgba-unorm"],
  ["DXT5", 0, "bc3-rgba-unorm"],
  ["ETC1", 0, "etc2-rgb8unorm"],
  ["DX10", 95, "bc6h-rgb-ufloat"],
  ["DX10", 96, "bc6h-rgb-float"],
])(
  "preserves r187 %s/%i blocks and constructs native 2D and cube textures",
  async (code, dxgi, format) => {
    for (const cube of [false, true]) {
      const encoded = dds(code, dxgi, cube),
        ref = new DDSLoader().parse(encoded, true);
      if (dxgi)
        expect(ref.format).toBe(
          dxgi === 95 ? RGB_BPTC_UNSIGNED_Format : RGB_BPTC_SIGNED_Format,
        );
      const actual = await createDdsBlockLoader({
        supportedFormats: [format],
      }).load(new Response(encoded), "file.dds");
      expect(actual.format).toBe(format);
      expect(actual.dimension).toBe(cube ? "cube" : "2d");
      const texture = new Texture(actual);
      expect(texture.format).toBe(format);
      expect(actual.levels.length).toBe(3);
      for (let m = 0; m < 3; m++) {
        const refs = ref.mipmaps.filter((_, i) => i % 3 === m);
        expect([...actual.levels[m]]).toEqual(refs.flatMap((r) => [...r.data]));
      }
      const face = cube ? 4 : 0,
        one = createDdsBlockLoader({ face, mipmaps: false }).parse(encoded);
      expect(one.dimension).toBe("2d");
      expect(one.levels).toEqual([ref.mipmaps[face * 3].data]);
      texture.dispose();
    }
  },
);
it("checks DX10 resource shape, filter capabilities, byte limits and all faces before publishing", async () => {
  const all = dds("DX10", 95, true);
  expect(() =>
    createDdsBlockLoader({ face: 0, mipmaps: false }).parse(all.slice(0, -1)),
  ).toThrow();
  for (const [offset, v] of [
    [128, 42],
    [132, 4],
    [136, 0],
    [140, 2],
    [12, 5],
    [16, 6],
  ]) {
    const malformed = all.slice(0);
    new DataView(malformed).setUint32(offset, v, true);
    expect(() => createDdsBlockLoader().parse(malformed)).toThrow();
  }
  expect(() => createDdsBlockLoader().parse(all.slice(0, 144))).toThrow();
  expect(() =>
    createDdsBlockLoader({ colorSpace: "srgb" }).parse(all),
  ).toThrow();
  expect(() =>
    createDdsBlockLoader({ supportedFormats: [] }).parse(all),
  ).toThrow();
  expect(() => createDdsBlockLoader({ face: 6 }).parse(all)).toThrow();
  expect(() => createDdsBlockLoader({ face: -1 })).toThrow();
  expect(() => createDdsBlockLoader({ maximumBytes: 0 })).toThrow();
  const small = createDdsBlockLoader({ maximumBytes: all.byteLength - 1 });
  expect(() => small.parse(all)).toThrow();
  await expect(small.load(new Response(all), "test.dds")).rejects.toThrow();
});

it("matches CompressedTextureLoader face and mip placement for a single DDS cube", async () => {
  const encoded = dds("DXT1", 0, true);
  vi.stubGlobal("fetch", async () => ({
    status: 200,
    arrayBuffer: async () => encoded,
  }));
  try {
    const loader = new CompressedTextureLoader();
    loader.parse = (buffer, mips) => new DDSLoader().parse(buffer, mips);
    const reference = await new Promise((resolve, reject) =>
      loader.load("https://assets.test/cube.dds", resolve, undefined, reject),
    );
    const native = await createDdsBlockLoader({
      supportedFormats: ["bc1-rgba-unorm"],
    }).load(new Response(encoded), "cube.dds");
    expect(reference.image).toHaveLength(6);
    expect(native.levels).toHaveLength(3);
    for (const [level, bytes] of native.levels.entries())
      expect([...bytes]).toEqual(
        reference.image.flatMap((face) => [...face.mipmaps[level].data]),
      );
    reference.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
