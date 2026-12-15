import { expect, it } from "vitest";
import {
  RGB_PVRTC_2BPPV1_Format,
  RGBA_PVRTC_2BPPV1_Format,
  RGB_PVRTC_4BPPV1_Format,
  RGBA_PVRTC_4BPPV1_Format,
} from "three";
import { PVRLoader } from "three/addons/loaders/PVRLoader.js";
import { createPvrLoader } from "../src/pvr.js";
const v3 = [0x03525650, 0, 3, 0, 1, 0, 8, 8, 1, 1, 6, 2, 3];
const v2 = [52, 8, 16, 0, 24, 32, 2, 0, 0, 0, 0, 0x21525650, 1];
function file(words: number[], size: number) {
  const bytes = new Uint8Array(size);
  words.forEach((w, i) => new DataView(bytes.buffer).setUint32(4 * i, w, true));
  return bytes;
}
const load = (b: Uint8Array<ArrayBuffer>) =>
  createPvrLoader().load(new Response(b), "grid.pvr");
it("groups interleaved cube faces into individual mip chains after metadata", async () => {
  const b = file(v3, 55 + 12 * 32);
  for (let i = 0; i < 12; i++) b.fill(i, 55 + i * 32, 55 + (i + 1) * 32);
  const a = await load(b);
  expect([a.bitsPerPixel, a.alpha, a.colorSpace]).toEqual([4, true, "srgb"]);
  for (const [i, face] of a.faces.entries())
    expect(face.map((m) => [m.width, m.height, m.data[31]])).toEqual([
      [8, 8, i],
      [4, 4, i + 6],
    ]);
});
it("reads legacy RGB 2bpp textures", async () => {
  const a = await load(file(v2, 84));
  expect([a.width, a.height, a.bitsPerPixel, a.alpha, a.faces.length]).toEqual([
    16,
    8,
    2,
    false,
    1,
  ]);
});
it("rejects inconsistent headers and incomplete or excess payloads", async () => {
  expect(() => createPvrLoader({ maximumBytes: 0 })).toThrow();
  for (const [i, value] of [
    [0, 7],
    [2, 4],
    [3, 1],
    [4, 2],
    [6, 0],
    [7, 7],
    [8, 2],
    [9, 2],
    [10, 3],
    [11, 5],
    [12, 999],
  ]) {
    const w = v3.slice();
    w[i] = value;
    await expect(load(file(w, 439))).rejects.toThrow();
  }
  for (const b of [
    file(v2, 85),
    file(v3, 438),
    file(v3, 440),
    new Uint8Array(12),
  ])
    await expect(load(b)).rejects.toThrow();
});

it("reads legacy RGBA 4bpp and rejects inconsistent v2 format and layout declarations", async () => {
  const words = v2.slice();
  // The v2 low flag byte selects PVRTC4 and the alpha mask declares RGBA.
  words[2] = 8;
  words[4] = 25;
  words[6] = 4;
  words[10] = 0xff000000;
  const data = file(words, 84);
  data[83] = 211;
  const image = await load(data);
  expect([
    image.width,
    image.height,
    image.bitsPerPixel,
    image.alpha,
    image.faces[0][0].data[31],
  ]).toEqual([8, 8, 4, true, 211]);
  for (const [index, value] of [
    [4, 26],
    [6, 2],
    [0, 48],
    [1, 0],
  ]) {
    const invalid = words.slice();
    invalid[index] = value;
    await expect(load(file(invalid, 84))).rejects.toThrow(RangeError);
  }
});

it.each([
  [0, 2, false, RGB_PVRTC_2BPPV1_Format],
  [1, 2, true, RGBA_PVRTC_2BPPV1_Format],
  [2, 4, false, RGB_PVRTC_4BPPV1_Format],
  [3, 4, true, RGBA_PVRTC_4BPPV1_Format],
] as const)(
  "matches r187 PVRTC1 code %i for v2 images and v3 cubemaps",
  async (code, bits, alpha, format) => {
    // Three mip levels include the minimum two-by-two block footprint.
    const flatSize = bits === 2 ? 128 + 32 + 32 : 256 + 64 + 32;
    const cubeSize = 6 * (bits === 2 ? 256 + 64 + 32 : 512 + 128 + 32);
    const flat = file(
      [
        52,
        16,
        32,
        2,
        bits === 2 ? 24 : 25,
        flatSize,
        bits,
        0,
        0,
        0,
        alpha ? 0xff000000 : 0,
        0x21525650,
        1,
      ],
      52 + flatSize,
    );
    const cube = file(
      [0x03525650, 0, code, 0, 0, 0, 32, 32, 1, 1, 6, 3, 3],
      55 + cubeSize,
    );
    for (const bytes of [flat, cube]) {
      for (let i = 52; i < bytes.length; i++)
        bytes[i] = (i * 7 + Math.floor(i / 32)) & 255;
      const reference = new PVRLoader().parse(bytes.buffer, true);
      const actual = await load(bytes);
      expect(reference.format).toBe(format);
      expect([actual.bitsPerPixel, actual.alpha]).toEqual([bits, alpha]);
      expect([actual.width, actual.height]).toEqual([
        reference.width,
        reference.height,
      ]);
      expect(actual.faces).toHaveLength(reference.isCubemap ? 6 : 1);
      for (const [i, face] of actual.faces.entries()) {
        expect(face).toHaveLength(reference.mipmapCount);
        for (const [level, mip] of face.entries()) {
          expect(mip).toEqual(
            reference.mipmaps[i * reference.mipmapCount + level],
          );
        }
      }
    }
  },
);
