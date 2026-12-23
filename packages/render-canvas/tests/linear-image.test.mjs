import { expect, it } from "vitest";
import { drawLinearImage, linearizeImageData } from "../src/linear-image.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([Uint8Array, Uint8ClampedArray, Float32Array, Float64Array])(
  "matches r187 all-channel image conversion with %s storage",
  (Storage) => {
    const data =
      Storage.BYTES_PER_ELEMENT === 1
        ? Storage.from({ length: 256 }, (_, i) => i)
        : Storage.from([-1, 0, 0.025, 0.5, 1, 2, 3, 0.8]);
    const original = data.slice();
    const image = { width: data.length / 4, height: 1, data };
    const expected = reference("sRGBToLinear " + Storage.name),
      actual = linearizeImageData(image);
    expect(actual.data.constructor).toBe(Storage);
    expect(actual.width).toBe(expected.width);
    expect(actual.height).toBe(1);
    if (data.BYTES_PER_ELEMENT === 1)
      expect(actual.data).toEqual(expected.data);
    else
      actual.data.forEach((value, i) =>
        expect(value).toBeCloseTo(expected.data[i], 8),
      );
    expect(data).toEqual(original);
    expect(actual.data.buffer).not.toBe(data.buffer);
  },
);
it("rejects invalid dimensions, aliased canvases and missing contexts", () => {
  expect(() =>
    linearizeImageData({ width: 2, height: 2, data: new Uint8Array(8) }),
  ).toThrow(RangeError);
  const canvas = { width: 1, height: 1, getContext: () => null };
  expect(() => drawLinearImage(canvas, canvas)).toThrow(RangeError);
  expect(() => drawLinearImage({ width: 2, height: 2 }, canvas)).toThrow(/2D/);
});

it("writes rounded per-channel ImageData back to the supplied canvas at the source dimensions", () => {
  const source = { width: 2, height: 1 };
  const pixels = {
    ...source,
    data: Uint8ClampedArray.of(128, 7, 200, 130, 12, 14, 255, 65),
  };
  const calls = [];
  const ctx = {
    drawImage(...args) {
      calls.push(args);
    },
    getImageData(...args) {
      calls.push(args);
      return pixels;
    },
    putImageData(...args) {
      calls.push(args);
    },
  };
  const canvas = { width: 7, height: 7, getContext: () => ctx };
  expect(drawLinearImage(source, canvas)).toBe(canvas);
  expect([canvas.width, canvas.height]).toEqual([2, 1]);
  expect(calls).toEqual([
    [source, 0, 0, 2, 1],
    [0, 0, 2, 1],
    [pixels, 0, 0],
  ]);
  expect(Array.from(pixels.data)).toEqual([55, 1, 147, 57, 1, 1, 255, 13]);
});
