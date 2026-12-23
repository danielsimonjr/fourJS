import { expect, it } from "vitest";
import { parse3dlLut, parseCubeLut, parseImageLut } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 float CUBE and 3DL channel order and precision", () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    [i * 1.5, 7 - i, i % 3].join(" "),
  ).join("\n");
  for (const [format, header, parse] of [
    [
      "CUBE",
      'TITLE "test"\nDOMAIN_MIN -1 0 2\nDOMAIN_MAX 1 3 4\nLUT_3D_SIZE 2',
      parseCubeLut,
    ],
    ["3DL", "0 15", parse3dlLut],
  ]) {
    const text = header + "\n" + rows;
    const actual = parse(text, 96);
    const expected = recording(format);
    expect(actual.size).toBe(expected.size);
    expect(actual.rgb).toEqual(expected.rgba.filter((_, i) => i % 4 !== 3));
    if (expected.title) {
      expect(actual.title).toBe(expected.title);
      expect(actual.domainMin).toEqual(expected.domainMin);
      expect(actual.domainMax).toEqual(expected.domainMax);
    }
    expect(() => parse(text, 95)).toThrow();
    expect(() => parse(text, NaN)).toThrow(RangeError);
  }
});
it("converts horizontal or vertical decoded image strips to r187 volume bytes", () => {
  const data = Uint8ClampedArray.from({ length: 32 }, (_, i) => i);
  const expected = recording("image strip");
  const vertical = parseImageLut(data, 2, 4);
  expect(vertical.data).toEqual(expected);
  const horizontal = new Uint8Array([
    ...data.slice(0, 8),
    ...data.slice(16, 24),
    ...data.slice(8, 16),
    ...data.slice(24),
  ]);
  expect(parseImageLut(horizontal, 4, 2)).toEqual(vertical);
  data.fill(0);
  expect(vertical.data).toEqual(expected);
  expect(() => parseImageLut(data, 2, 8)).toThrow();
  expect(() => parseImageLut(data.subarray(1), 2, 4)).toThrow();
});

it("rejects a long malformed LUT number in linear time", () => {
  const digits = "1".repeat(400_000);
  for (const field of [digits + "x", digits + "." + digits + "x"]) {
    const started = performance.now();
    expect(() => parseCubeLut("LUT_3D_SIZE 2\n" + field + " 0 0\n")).toThrow(
      /three finite LUT components/,
    );
    expect(() => parse3dlLut("0 15\n" + field + " 0 0\n")).toThrow(
      /three finite LUT components/,
    );
    expect(performance.now() - started).toBeLessThan(2000);
  }
  const lut = parseCubeLut(
    "LUT_3D_SIZE 2\n" + "1. .5 2e-1\n" + "+1.25E+0 -0.5 3\n".repeat(7),
  );
  expect(Array.from(lut.rgb.subarray(0, 6))).toEqual([
    1,
    0.5,
    Math.fround(0.2),
    1.25,
    -0.5,
    3,
  ]);
});
