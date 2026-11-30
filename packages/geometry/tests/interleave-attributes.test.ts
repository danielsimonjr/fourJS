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
