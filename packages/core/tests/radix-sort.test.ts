import { expect, it } from "vitest";
import { radixSort } from "../src/index.js";

it("preserves record order among equal keys in both directions", () => {
  const records = Array.from({ length: 2048 }, (_, i) => ({
    i,
    key: Math.imul(i % 97, 2654435761) >>> 0,
  }));
  for (const descending of [true, false]) {
    const input = records.slice();
    radixSort(input, {
      key: (r) => r.key,
      descending,
      scratch: new Array<(typeof records)[number]>(input.length),
    });
    expect(input).toEqual(
      records
        .slice()
        .sort((a, b) => (descending ? b.key - a.key : a.key - b.key)),
    );
  }
});

it("supports typed buffers and rejects overlapping or undersized scratch", () => {
  const buffer = Uint32Array.of(0xffffffff, 0, 0x80000000, 1, 0, 0, 0, 0);
  const values = buffer.subarray(0, 4);
  expect(() => radixSort(values, { scratch: buffer.subarray(3, 7) })).toThrow(
    RangeError,
  );
  expect(() => radixSort(values, { scratch: [] })).toThrow(RangeError);
  radixSort(values, { scratch: buffer.subarray(4) });
  expect([...values]).toEqual([0, 1, 0x80000000, 0xffffffff]);
  radixSort([]);
});

it("allocates scratch when sorting unsigned keys without options", () => {
  const values = Uint32Array.of(0xffffffff, 0, 10, 3);
  radixSort(values);
  expect(values).toEqual(Uint32Array.of(0, 3, 10, 0xffffffff));
});
