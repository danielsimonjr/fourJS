import { expect, it } from "vitest";
import {
  createRadianceCube,
  encodeFloat16,
  decodeFloat16,
  float16Words,
  Texture,
} from "../src/index.js";

it("packs six independent linear faces with float-range radiance and owns the packed snapshot", () => {
  const data = Float32Array.from({ length: 24 }, (_, i) => i / 2);
  const cube = createRadianceCube(
    { width: 1, height: 1, data },
    { filter: "nearest" },
  );
  expect([
    cube.dimension,
    cube.format,
    cube.colorSpace,
    cube.byteLength,
  ]).toEqual(["cube", "rgba16float", "linear", 48]);
  expect(Array.from(float16Words(cube.data!), decodeFloat16)).toEqual(
    Array.from(data),
  );
  data.fill(0);
  expect(decodeFloat16(float16Words(cube.data!)[20])).toBe(10);
  cube.dispose();
  for (const [width, height] of [
    [1, 2],
    [0, 0],
    [1.5, 1.5],
    [2, 2],
  ])
    expect(() => createRadianceCube({ width, height, data })).toThrow(
      RangeError,
    );
  data[0] = NaN;
  expect(() => createRadianceCube({ width: 1, height: 1, data })).toThrow(
    /finite/,
  );
  expect(
    () =>
      new Texture({
        width: 1,
        height: 1,
        data: new Uint8Array(4),
        format: "rgba16float",
      }),
  ).toThrow(/8 bytes/);
  expect(
    () =>
      new Texture({
        width: 1,
        height: 1,
        colorSpace: "srgb",
        format: "rgba16float",
      }),
  ).toThrow(/linear/);
  expect(
    () =>
      new Texture({
        width: 1,
        height: 1,
        role: "color",
        format: "rgba16float",
      }),
  ).toThrow(/linear/);
});
it("rounds binary16 boundaries to nearest even and decodes unaligned bytes", () => {
  for (const [value, bits] of [
    [0, 0],
    [-0, 32768],
    [2 ** -26, 0],
    [2 ** -24, 1],
    [2 ** -14, 1024],
    [1 + 2 ** -11, 15360],
    [1 + 3 * 2 ** -11, 15362],
    [-4, 0xc400],
    [1e6, 0x7bff],
    [-Number.MAX_VALUE, 0xfbff],
    [Infinity, 0x7c00],
    [-Infinity, 0xfc00],
  ])
    expect(encodeFloat16(value)).toBe(bits);
  expect(decodeFloat16(encodeFloat16(NaN))).toBeNaN();
  expect(decodeFloat16(1)).toBe(2 ** -24);
  expect(decodeFloat16(0xfc00)).toBe(-Infinity);
  const storage = new Uint8Array(3);
  storage.set(new Uint8Array(new Uint16Array([0x4000]).buffer), 1);
  expect(float16Words(storage.subarray(1))[0]).toBe(0x4000);
});
