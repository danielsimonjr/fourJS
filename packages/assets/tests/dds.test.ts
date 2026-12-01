import { expect, it } from "vitest";
import { createDdsTextureLoader, type DdsTextureOptions } from "../src/dds.js";
function image(format: string, width = 4, height = 4, payload = 16) {
  const data = new Uint8Array(128 + payload),
    v = new DataView(data.buffer);
  function word(off: number, n: number) {
    v.setUint32(off, n, true);
  }
  word(0, 0x20534444);
  word(4, 124);
  word(76, 32);
  word(16, width);
  word(12, height);
  word(80, 4);
  data.set(new TextEncoder().encode(format), 84);
  return { data, v, word };
}
const load = (data: Uint8Array<ArrayBuffer>, options: DdsTextureOptions = {}) =>
  createDdsTextureLoader({ flipY: false, ...options }).load(
    new Response(data),
    "test.dds",
  );
it("reads BC1 endpoint selectors, alpha and clipped edge blocks", async () => {
  const { data, v } = image("DXT1", 3, 1, 8);
  v.setUint16(130, 0xffff, true);
  v.setUint32(132, 0x39, true);
  expect([...(await load(data)).data]).toEqual([
    255, 255, 255, 255, 127, 127, 127, 255, 0, 0, 0, 0,
  ]);
});
it("decodes explicit and interpolated alpha, including the two DXT5 tables", async () => {
  const d3 = image("DXT3");
  d3.data[128] = 0xe1;
  d3.v.setUint16(136, 0xf800, true);
  expect([...(await load(d3.data)).data.slice(0, 8)]).toEqual([
    255, 0, 0, 17, 255, 0, 0, 238,
  ]);
  const d5 = image("DXT5");
  d5.data.set([200, 60, 2 | (7 << 3)], 128);
  expect((await load(d5.data)).data[3]).toBe(180);
  expect((await load(d5.data)).data[7]).toBe(80);
  d5.data.set([20, 120, 6 | (7 << 3)], 128);
  expect((await load(d5.data)).data[3]).toBe(0);
  expect((await load(d5.data)).data[7]).toBe(255);
});
it("selects mip/face pairs and rejects an incomplete cube, including truncation after the selected face", async () => {
  const { data, word, v } = image("DXT1", 4, 4, 6 * 3 * 8);
  word(8, 0x20000);
  word(28, 3);
  word(112, 0xfe00);
  v.setUint16(128 + (4 * 3 + 2) * 8, 0x07e0, true);
  const mip = await load(data, { face: 4, level: 2 });
  expect([mip.width, mip.height, ...mip.data]).toEqual([1, 1, 0, 255, 0, 255]);
  await expect(load(data.slice(0, -1))).rejects.toThrow();
  word(112, 0x600);
  await expect(load(data)).rejects.toThrow();
});
it("reads pitched BGRA and opaque RGBX rows, and enforces decode limits", async () => {
  const { data, word } = image("ABCD", 1, 2, 16);
  word(8, 8);
  word(20, 8);
  word(80, 0x41);
  word(88, 32);
  word(92, 0xff0000);
  word(96, 0xff00);
  word(100, 255);
  word(104, 0xff000000);
  data.set([1, 2, 3, 4], 128);
  data.set([5, 6, 7, 8], 136);
  expect([...(await load(data)).data]).toEqual([3, 2, 1, 4, 7, 6, 5, 8]);
  word(92, 255);
  word(100, 0xff0000);
  word(104, 0);
  expect([...(await load(data)).data.slice(0, 4)]).toEqual([1, 2, 3, 255]);
  await expect(load(data, { maximumDecodedBytes: 4 })).rejects.toThrow();
  word(20, 2);
  await expect(load(data)).rejects.toThrow();
});
it("rejects unsupported DDS formats, impossible selections and malformed headers", async () => {
  expect(() => createDdsTextureLoader({ face: -1 })).toThrow();
  const { data, word } = image("DX10");
  await expect(load(data)).rejects.toThrow();
  await expect(load(data, { level: 2 })).rejects.toThrow();
  await expect(load(data, { face: 1 })).rejects.toThrow();
  word(4, 0);
  await expect(load(data)).rejects.toThrow();
});
it("handles padded 24-bit BGR rows with odd widths", async () => {
  const { data, word } = image("none", 1, 2, 8);
  word(8, 8);
  word(20, 4);
  word(80, 0x40);
  word(88, 24);
  word(92, 0xff0000);
  word(96, 0xff00);
  word(100, 255);
  data.set([12, 13, 14, 99, 15, 16, 17, 99], 128);
  expect([...(await load(data)).data]).toEqual([
    14, 13, 12, 255, 17, 16, 15, 255,
  ]);
});

it("matches r187 ETC1 cubemap surfaces and expands each selected block", async () => {
  const { DDSLoader } = await import("three/addons/loaders/DDSLoader.js");
  const { RGB_ETC1_Format } = await import("three");
  const { data, word } = image("ETC1", 4, 4, 6 * 3 * 8);
  word(8, 0x20000);
  word(28, 3);
  word(112, 0xfe00);
  for (let i = 0; i < 18; i++) {
    data.set([0x12 + i, 0x38, 0x57, 0, 0, 0, 0, 0], 128 + i * 8);
  }
  const parsed = new DDSLoader().parse(data.buffer, true);
  expect(parsed.format).toBe(RGB_ETC1_Format);
  expect(parsed.isCubemap).toBe(true);
  expect(parsed.mipmapCount).toBe(3);
  for (const [i, ref] of parsed.mipmaps.entries()) {
    const level = i % 3,
      face = Math.floor(i / 3);
    const decoded = await load(data, { face, level });
    expect([decoded.width, decoded.height]).toEqual([ref.width, ref.height]);
    const block = ref.data;
    for (let j = 0; j < decoded.width * decoded.height; j++) {
      const high = j % decoded.width < 2;
      const expected = [...block.subarray(0, 3)].map((byte) =>
        Math.min(255, (high ? byte >>> 4 : byte & 15) * 17 + 2),
      );
      expect([...decoded.data.subarray(j * 4, j * 4 + 4)]).toEqual([
        ...expected,
        255,
      ]);
    }
  }
  await expect(load(data.subarray(0, -1))).rejects.toThrow();
});
