import { expect, it } from "vitest";
import {
  quantizeAttribute,
  dequantizeAttribute,
} from "../src/quantize-attribute.js";
it("preserves positions, tiled UVs and constant axes within half a quantization step", () => {
  for (const bits of [8, 16] as const)
    for (const width of [2, 3]) {
      const source = Float32Array.from({ length: 621 * width }, (_, i) =>
        i % width === 0 ? -17 : 300 * Math.sin(i),
      );
      const packed = quantizeAttribute(source, width, bits),
        decoded = dequantizeAttribute(packed);
      expect(packed.values.byteLength).toBe((source.length * bits) / 8);
      for (let i = 0; i < source.length; i++)
        expect(Math.abs(decoded[i] - source[i])).toBeLessThanOrEqual(
          packed.scale[i % width] / 2 + 0.00002,
        );
    }
});
it("handles empty streams and rejects invalid tuples", () => {
  expect(
    dequantizeAttribute(quantizeAttribute(new Float32Array(), 3)),
  ).toHaveLength(0);
  expect(() => quantizeAttribute(Float32Array.of(0), 2)).toThrow(RangeError);
  expect(() => quantizeAttribute(Float32Array.of(NaN), 1)).toThrow(RangeError);
  expect(() =>
    dequantizeAttribute({
      values: new Uint8Array(1),
      offset: new Float64Array(2),
      scale: new Float64Array(2),
    }),
  ).toThrow(RangeError);
});
