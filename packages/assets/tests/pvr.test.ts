import { expect, it } from "vitest";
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
