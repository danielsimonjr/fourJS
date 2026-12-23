import { expect, it } from "vitest";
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
    const result = mergeAttributes([loose, field]);
    // three r187 mergeAttributes
    expect(result.array).toEqual(Uint8Array.of(70, 90, 1, 2, 30, 40));
    expect(result.count).toBe(3);
    const values = normalized
      ? [
          [0.27450980392156865, 0.35294117647058826],
          [0.00392156862745098, 0.00784313725490196],
          [0.11764705882352941, 0.1568627450980392],
        ]
      : [
          [70, 90],
          [1, 2],
          [30, 40],
        ];
    for (let i = 0; i < result.count; i++)
      expect([result.getX(i), result.getY(i)]).toEqual(values[i]);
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
  for (const other of [
    new BufferAttribute(new Uint16Array(4), 2),
    new BufferAttribute(new Uint8Array(4), 1),
    new BufferAttribute(new Uint8Array(4), 2, true),
  ])
    expect(() => mergeAttributes([a, other])).toThrow(/Incompatible/);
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
