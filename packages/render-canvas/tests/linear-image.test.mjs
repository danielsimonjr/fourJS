import { expect, it } from "vitest";
import { ImageUtils } from "three";
import { drawLinearImage, linearizeImageData } from "../src/linear-image.js";

it.each([Uint8Array, Uint8ClampedArray, Float32Array, Float64Array])(
  "matches r187 all-channel image conversion with %s storage",
  (Storage) => {
    const data =
      Storage.BYTES_PER_ELEMENT === 1
        ? Storage.from({ length: 256 }, (_, i) => i)
        : Storage.from([-1, 0, 0.025, 0.5, 1, 2, 3, 0.8]);
    const original = data.slice();
    const image = { width: data.length / 4, height: 1, data };
    const expected = ImageUtils.sRGBToLinear(image),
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
