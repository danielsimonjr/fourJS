import { remapVertexStream } from "../src/interleave-attributes.js";
import { expect, it } from "vitest";
import {
  interleaveAttributes,
  deinterleaveAttribute,
} from "../src/interleave-attributes.js";
it("round trips mixed-width slices with natural alignment and exact float bits", () => {
  const words = Uint32Array.of(0x7fc00037, 0x80000000);
  const streams = [
    { array: Uint8Array.of(99, 1, 2).subarray(1), width: 1 },
    { array: new Float32Array(words.buffer), width: 1 },
    { array: Float64Array.of(-1, 5), width: 1 },
  ];
  const packed = interleaveAttributes(streams);
  expect(packed.stride).toBe(16);
  expect(packed.fields.map((f) => f.offset)).toEqual([0, 4, 8]);
  const float = deinterleaveAttribute(packed, 1).array;
  expect(new Uint32Array(float.buffer)).toEqual(words);
  expect(deinterleaveAttribute(packed, 2)).toEqual(streams[2]);
  expect(deinterleaveAttribute(packed, 0)).toEqual(streams[0]);
  packed.bytes.fill(0);
  expect(new Uint32Array(float.buffer)).toEqual(words);
});
it("handles empty streams and refuses inconsistent layouts", () => {
  const stream = { array: new Float32Array(0), width: 3 };
  const p = interleaveAttributes([stream]);
  expect(deinterleaveAttribute(p, 0)).toEqual(stream);
  expect(interleaveAttributes([]).bytes).toHaveLength(0);
  expect(() => interleaveAttributes([{ ...stream, width: 0 }])).toThrow();
  expect(() =>
    interleaveAttributes([stream, { array: Uint8Array.of(1), width: 1 }]),
  ).toThrow();
  expect(() => deinterleaveAttribute(p, 1)).toThrow();
  expect(() => deinterleaveAttribute({ ...p, stride: 1 }, 0)).toThrow();
});

it("gathers repeated records as one buffer and preserves row padding", () => {
  const stream = { array: Int16Array.of(9, 8, 7, 6, 5, 4), width: 2 };
  const packed = interleaveAttributes([
    stream,
    { array: Uint8Array.of(11, 22, 33), width: 1 },
  ]);
  packed.bytes[7] = 91;
  const remapped = remapVertexStream(packed, [2, 0, 0]);
  expect(remapped.fields).toBe(packed.fields);
  expect([...deinterleaveAttribute(remapped, 0).array]).toEqual([
    5, 4, 9, 8, 9, 8,
  ]);
  expect([...deinterleaveAttribute(remapped, 1).array]).toEqual([33, 11, 11]);
  expect(remapped.bytes[15]).toBe(91);
  expect(remapVertexStream(stream, [2, 0, 0])).toEqual(
    deinterleaveAttribute(remapped, 0),
  );
  expect(() => remapVertexStream(stream, [-1])).toThrow(RangeError);
  expect(() => remapVertexStream(stream, [3])).toThrow(RangeError);
  expect(remapVertexStream(interleaveAttributes([]), []).bytes).toHaveLength(0);
});

it("remaps sliced, clamped and multi-byte arrays without reading neighboring records", () => {
  const a = Uint8ClampedArray.of(255, 10, 20, 30, 40, 244);
  const out = remapVertexStream(
    { array: a.subarray(1, 5), width: 2 },
    [1, 1, 0],
  );
  expect(out.array).toBeInstanceOf(Uint8ClampedArray);
  expect([...out.array]).toEqual([30, 40, 30, 40, 10, 20]);
  const packed = interleaveAttributes([{ array: a.subarray(1, 5), width: 2 }]);
  const sliced = packed.bytes.subarray(4);
  expect([
    ...deinterleaveAttribute(
      remapVertexStream({ ...packed, bytes: sliced }, [0, 0]),
      0,
    ).array,
  ]).toEqual([30, 40, 30, 40]);
  expect(() =>
    remapVertexStream({ array: Float32Array.of(1), width: 0.5 }, [0]),
  ).toThrow(RangeError);
});
