import { expect, it } from "vitest";
import { exportKtx2, parseKtx2 } from "../src/index.js";
it("writes sliced sRGB RGBA bytes, an untransferred alpha descriptor and the native row order", () => {
  const data = Uint8Array.from([99, 1, 2, 3, 4, 5, 6, 7, 8, 99]).subarray(1, 9);
  const out = exportKtx2({ width: 1, height: 2, data, colorSpace: "srgb" }),
    info = parseKtx2(out.buffer);
  expect(info.vkFormat).toBe(43);
  expect(info.orientation).toBe("ru");
  expect(out[104 + 28 + 16 * 3 + 3]).toBe(31);
  expect(out.slice(info.levels[0].byteOffset)).toEqual(data);
});
it("preserves binary16 payloads and floating-point volumes", () => {
  const half = exportKtx2({
    width: 1,
    height: 1,
    channels: 2,
    data: new Uint16Array([0x8000, 0x7c00]),
    colorSpace: "none",
  });
  const info = parseKtx2(half.buffer);
  expect(info.vkFormat).toBe(83);
  expect([...half.slice(info.levels[0].byteOffset)]).toEqual([0, 128, 0, 124]);
  const buf = exportKtx2({
    width: 1,
    height: 1,
    depth: 2,
    channels: 1,
    data: new Float32Array([-2.5, 3]),
    topRowFirst: true,
  });
  const v = parseKtx2(buf.buffer);
  expect([v.vkFormat, v.depth, v.orientation]).toEqual([100, 2, "rdi"]);
  expect(
    new DataView(buf.buffer).getFloat32(v.levels[0].byteOffset, true),
  ).toBe(-2.5);
});
it("rejects wrong lengths and nonlinear floats", () => {
  expect(() =>
    exportKtx2({ width: 2, height: 1, data: new Uint8Array(3) }),
  ).toThrow();
  expect(() =>
    exportKtx2({
      width: 1,
      height: 1,
      data: new Float32Array(4),
      colorSpace: "srgb",
    }),
  ).toThrow();
});
