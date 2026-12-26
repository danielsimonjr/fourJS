import { expect, it } from "vitest";
import { JxlBitReader, unpackSigned } from "../src/jxl-bit-reader.js";
import { probeJxlSize } from "../src/jxl-size.js";

const reader = (...bytes: number[]) => new JxlBitReader(Uint8Array.from(bytes));

it("reads unaligned LSB-first unsigned fields across the refill boundary", () => {
  const bits = reader(0x5a, 0x34, 0x12, 0xef, 0x0d);
  expect(bits.readBits(0)).toBe(0);
  expect(bits.peekBits(8)).toBe(0x5a);
  expect(bits.peekBits(4)).toBe(10);
  bits.skipBits(4);
  expect(bits.readBits(32)).toBe(0xdef12345);
  expect(bits.bitPosition).toBe(36);
  expect(() => bits.byteOffset).toThrow(/aligned/);
  bits.zeroPadToByte();
  bits.zeroPadToByte();
  expect(bits.byteOffset).toBe(5);
  bits.checkBounds();
});

it("skips across buffered and unread bytes, preserving the new bit offset", () => {
  const bits = reader(1, 2, 3, 4, 0x58, 0x0a);
  expect(bits.readBool()).toBe(true);
  bits.skip(34);
  expect(bits.readBits(8)).toBe(0x4b);
  expect(() => bits.zeroPadToByte()).toThrow(/padding/);
});

it("uses the supplied view and stops before adjacent section bytes", () => {
  const view = Uint8Array.of(9, 8, 7, 6, 5).subarray(1, 4);
  for (const [start, length] of [
    [0.5, 1],
    [0, NaN],
    [-1, 1],
    [0, -1],
    [4, 0],
    [2, 2],
  ])
    expect(() => new JxlBitReader(view, start, length)).toThrow(/range/);
  const bits = new JxlBitReader(view, 1, 1);
  expect(bits.byteOffset).toBe(1);
  expect(bits.bitLength).toBe(16);
  expect(bits.peekBits(24)).toBe(7);
  expect(() => bits.readBits(32)).toThrow(/unexpected end/);
  expect(() => bits.skip(9)).toThrow(/unexpected end/);
  expect(bits.readBits(8)).toBe(7);
  expect(bits.peekBits(1)).toBe(0);
  expect(() => bits.skipBits(1)).toThrow(/unexpected end/);
  expect(bits.bitPosition).toBe(16);
});

it("rejects invalid counts before moving the cursor", () => {
  const bits = reader(1);
  for (const count of [-1, 0.5, Infinity, NaN, 33]) {
    expect(() => bits.readBits(count)).toThrow(/count/);
    expect(() => bits.peekBits(count)).toThrow(/count/);
    expect(() => bits.skipBits(count)).toThrow(/count/);
  }
  expect(() => bits.skip(Infinity)).toThrow(/count/);
  expect(bits.bitPosition).toBe(0);
});

it("decodes constant and offset distributions and checks enum limits", () => {
  expect(reader(0).readEnum()).toBe(0);
  expect(reader(1).readEnum()).toBe(1);
  expect(reader(0x16).readEnum()).toBe(7);
  expect(reader(0xb7).readEnum()).toBe(63);
  expect(() => reader(0xbb).readEnum()).toThrow(/enum/);
  expect(reader(0x14).readU32({ bits: 3 }, 0, 0, 0)).toBe(5);
  expect([0, 1, 2, 3, 4].map(unpackSigned)).toEqual([0, -1, 1, -2, 2]);
});

it("handles all U64 selectors and refuses unsafe values", () => {
  expect(reader(0).readU64()).toBe(0);
  expect(reader(0x3d).readU64()).toBe(16);
  expect(reader(0xfe, 3).readU64()).toBe(272);
  expect(reader(7, 0x40, 1).readU64()).toBe(8193);
  expect(() =>
    new JxlBitReader(new Uint8Array(10).fill(255)).readU64(),
  ).toThrow(/safe integer/);
});

it("reads finite half-floats including subnormals", () => {
  expect(reader(0, 0xc0).readF16()).toBe(-2);
  expect(reader(1, 0).readF16()).toBe(2 ** -24);
  expect(() => reader(0, 0x7c).readF16()).toThrow(/non-finite/);
});

it("checks the final ratio bits after a 30-bit JPEG XL dimension", () => {
  const head = Uint8Array.of(255, 10, 0xfe, 0xff, 0xff, 0xff, 3);
  expect(probeJxlSize(head)).toEqual({ width: 2 ** 30, height: 2 ** 30 });
  for (let end = 2; end < head.length; end++)
    expect(() => probeJxlSize(head.subarray(0, end))).toThrow(/unexpected end/);
});

it("requires the codestream marker inside a complete container", () => {
  const head = Buffer.from(
    "0000000c4a584c200d0a870a0000000a6a786c63ff00",
    "hex",
  );
  expect(() => probeJxlSize(head)).toThrow(/Missing JPEG XL codestream/);
});

it("reads an explicit second dimension when the aspect ratio is zero", () => {
  expect(probeJxlSize(Uint8Array.of(255, 10, 3, 4))).toEqual({
    width: 24,
    height: 16,
  });
});
