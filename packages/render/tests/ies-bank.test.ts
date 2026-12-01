import { expect, it } from "vitest";
import { IesProfileBank, createIesTexture, Texture } from "../src/index.js";
it("packs independent light descriptors while sharing unchanged photometric texels", () => {
  const a = createIesTexture({
      width: 2,
      height: 1,
      data: Float32Array.of(0.1, 0.5),
    }),
    b = createIesTexture({
      width: 1,
      height: 2,
      data: Float32Array.of(0.25, 1),
    });
  const bank = new IesProfileBank();
  bank.update([a, b, null, a]);
  expect(Array.from(bank.data.slice(0, 12))).toEqual([
    24, 2, 1, 26, 1, 2, 0, 0, 0, 24, 2, 1,
  ]);
  expect(bank.data[25]).toBe(0.5);
  expect(bank.data[27]).toBe(1);
  const first = bank.data;
  bank.update([a, b, null, a]);
  expect(bank.data).toBe(first);
  a.markDirty();
  bank.update([a, b, null, a]);
  expect(bank.data).not.toBe(first);
  bank.update([]);
  expect(bank.data.length).toBe(24);
  expect(() => bank.update(Array(9).fill(a))).toThrow(/eight/);
  a.dispose();
  expect(() => bank.update([a])).toThrow(/live/);
  b.dispose();
});

it("packs shared projector RGB in linear light and invalidates optical records separately from image versions", () => {
  const image = new Texture({
    width: 1,
    height: 1,
    colorSpace: "srgb",
    data: Uint8Array.of(255, 128, 0, 32),
  });
  const bank = new IesProfileBank(),
    lens = new Float32Array(32);
  lens.set([1, 1, 0.5, 100]);
  bank.update([image, image], 3, lens);
  expect(Array.from(bank.data.slice(0, 6))).toEqual([56, 1, 1, 56, 1, 1]);
  expect(bank.data[24]).toBe(0.5);
  expect(bank.data[56]).toBe(1);
  expect(bank.data[57]).toBeCloseTo(0.21586);
  const version = bank.version;
  bank.update([image, image], 3, lens);
  expect(bank.version).toBe(version);
  lens[0] = 2;
  bank.update([image, image], 3, lens);
  expect(bank.data[24]).toBeCloseTo(2 / 3);
  expect(() => bank.update([image], 0)).toThrow(/rgba16float/);
  image.dispose();
  expect(() => bank.update([image], 1, lens)).toThrow(/RGBA8/);
});
