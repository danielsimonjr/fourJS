import { expect, it } from "vitest";
import { Float16BufferAttribute } from "../src/index.js";

it("reads, edits and gathers binary16 words with r187 truncation and saturation", () => {
  const a = new Float16BufferAttribute(new Uint16Array(8), 4);
  a.semantic = "_DATA";
  a.setXYZW(0, -0, 1.0009, 2 ** -24, Infinity)
    .setXY(1, -0.50045, -70000)
    .setZ(1, NaN)
    .setW(1, -Infinity);
  expect(
    Array.from(a.array, (bits, i) => (i === 6 ? bits & 0x7fff : bits)),
  ).toEqual([0x8000, 0x3c00, 1, 0x7bff, 0xb800, 0xfbff, 0x7e00, 0xfbff]);
  expect(Object.is(a.getX(0), -0)).toBe(true);
  expect(a.getY(0)).toBe(1);
  expect(a.getZ(0)).toBe(2 ** -24);
  expect(a.getW(0)).toBe(65504);
  const copy = a.clone(Uint32Array.of(1, 0, 1));
  expect(copy.semantic).toBe("_DATA");
  expect(copy.array.slice(4, 8)).toEqual(a.array.slice(0, 4));
  expect(copy.toFloat32()[2]).toBeNaN();
  const b = new Float16BufferAttribute([0, 0], 1, true, "instance").setX(
    1,
    0.5,
  );
  expect(b.getX(1)).toBe(32768 / 65535);
  expect(b.clone(Uint16Array.of(1)).array).toEqual(b.array);
  expect(() => b.setXYZ(0, 1, 2, 3)).toThrow("outside");
  expect(b.array[0]).toBe(0);
  expect(a.version).toBeGreaterThan(0);
});
