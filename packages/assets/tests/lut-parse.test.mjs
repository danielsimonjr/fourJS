import { FloatType } from "three";
import { LUT3dlLoader } from "three/addons/loaders/LUT3dlLoader.js";
import { LUTCubeLoader } from "three/addons/loaders/LUTCubeLoader.js";
import { LUTImageLoader } from "three/addons/loaders/LUTImageLoader.js";
import { expect, it } from "vitest";
import { parse3dlLut, parseCubeLut, parseImageLut } from "../src/index.js";

it("matches r187 float CUBE and 3DL channel order and precision", () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    [i * 1.5, 7 - i, i % 3].join(" "),
  ).join("\n");
  for (const [header, parse, reference] of [
    [
      'TITLE "test"\nDOMAIN_MIN -1 0 2\nDOMAIN_MAX 1 3 4\nLUT_3D_SIZE 2',
      parseCubeLut,
      new LUTCubeLoader(),
    ],
    ["0 15", parse3dlLut, new LUT3dlLoader()],
  ]) {
    const text = header + "\n" + rows;
    const actual = parse(text, 96);
    const expected = reference.setType(FloatType).parse(text);
    expect(actual.size).toBe(expected.size);
    expect(actual.rgb).toEqual(
      expected.texture3D.image.data.filter((_, i) => i % 4 !== 3),
    );
    if (expected.title) {
      expect(actual.title).toBe(expected.title);
      expect(actual.domainMin).toEqual(expected.domainMin.toArray());
      expect(actual.domainMax).toEqual(expected.domainMax.toArray());
    }
    expect(() => parse(text, 95)).toThrow();
    expect(() => parse(text, NaN)).toThrow(RangeError);
  }
});
it("converts horizontal or vertical decoded image strips to r187 volume bytes", () => {
  const data = Uint8ClampedArray.from({ length: 32 }, (_, i) => i);
  const expected = new LUTImageLoader().parse(data, 2);
  const vertical = parseImageLut(data, 2, 4);
  expect(vertical.data).toEqual(expected.texture3D.image.data);
  const horizontal = new Uint8Array([
    ...data.slice(0, 8),
    ...data.slice(16, 24),
    ...data.slice(8, 16),
    ...data.slice(24),
  ]);
  expect(parseImageLut(horizontal, 4, 2)).toEqual(vertical);
  data.fill(0);
  expect(vertical.data).toEqual(expected.texture3D.image.data);
  expect(() => parseImageLut(data, 2, 8)).toThrow();
  expect(() => parseImageLut(data.subarray(1), 2, 4)).toThrow();
});
