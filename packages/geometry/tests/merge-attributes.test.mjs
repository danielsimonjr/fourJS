import { expect, it, vi } from "vitest";
import * as T from "three";
import { mergeAttributes as reference } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BufferAttribute,
  Float16BufferAttribute,
  InterleavedStream,
  mergeAttributes,
} from "../src/index.js";

it.each([false, true])(
  "concatenates normalized=%s contiguous and interleaved fields like r187",
  (normalized) => {
    const src = new Uint8Array([9, 1, 2, 9, 30, 40]),
      field = new InterleavedStream(src, 3).field(1, 2, normalized);
    const loose = new BufferAttribute(new Uint8Array([70, 90]), 2, normalized);
    const packed = new T.InterleavedBufferAttribute(
      new T.InterleavedBuffer(src, 3),
      2,
      1,
      normalized,
    );
    const contiguous = new T.BufferAttribute(loose.array, 2, normalized);
    // r187 leaves the interleaved GPU type unset by default; compare like declarations.
    packed.gpuType = contiguous.gpuType;
    const ref = reference([contiguous, packed]);
    const result = mergeAttributes([loose, field]);
    expect(result.array).toEqual(ref.array);
    expect(result.count).toBe(ref.count);
    for (let i = 0; i < result.count; i++)
      expect([result.getX(i), result.getY(i)]).toEqual([
        ref.getX(i),
        ref.getY(i),
      ]);
    field.setComponent(0, 0, 0);
    expect(result.array[2]).toBe(1);
  },
);

it("preserves half-float bits, semantic and per-instance rate across independent batches", () => {
  const mk = (bits) => {
    const a = new Float16BufferAttribute(bits, 1, false, "instance");
    a.semantic = "HEAT";
    return a;
  };
  const first = mk([0x3c00, 0x8000]),
    next = mk([0x4000, 0x7e01]),
    result = mergeAttributes([first, mk([]), next]);
  expect(result.isFloat16BufferAttribute).toBe(true);
  expect(result.semantic).toBe("HEAT");
  expect(result.rate).toBe("instance");
  expect([...result.array]).toEqual([0x3c00, 0x8000, 0x4000, 0x7e01]);
  expect(result.getX(2)).toBe(2);
  const empty = mergeAttributes([mk([])]);
  expect(empty.count).toBe(0);
  expect(() => mergeAttributes([])).toThrow(/at least one/);
  expect(() =>
    mergeAttributes([
      first,
      new BufferAttribute(next.array, 1, false, "instance"),
    ]),
  ).toThrow();
});

it("rejects incompatible item widths, storage, normalization, input rate and semantics", () => {
  const a = new BufferAttribute(new Uint8Array(4), 2);
  const warn = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    for (const other of [
      new BufferAttribute(new Uint16Array(4), 2),
      new BufferAttribute(new Uint8Array(4), 1),
      new BufferAttribute(new Uint8Array(4), 2, true),
    ]) {
      expect(
        reference([
          new T.BufferAttribute(a.array, a.itemSize, a.normalized),
          new T.BufferAttribute(other.array, other.itemSize, other.normalized),
        ]),
      ).toBeNull();
      expect(() => mergeAttributes([a, other])).toThrow(/Incompatible/);
    }
  } finally {
    warn.mockRestore();
  }
  expect(() =>
    mergeAttributes([
      a,
      new BufferAttribute(new Uint8Array(4), 2, false, "instance"),
    ]),
  ).toThrow();
  const b = a.clone();
  b.semantic = "JOINT";
  expect(() => mergeAttributes([a, b])).toThrow();
});
