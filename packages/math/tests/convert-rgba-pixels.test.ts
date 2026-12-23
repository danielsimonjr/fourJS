import { expect, it } from "vitest";
import { ColorManagement, convertRgbaPixels } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("decodes every sRGB byte to float and keeps straight alpha", () => {
  const r187 = recording.inOrder("decodes every sRGB byte to float and keeps");

  const colors = new ColorManagement();
  const source = Uint8ClampedArray.from(
    { length: 256 * 4 },
    (_, i) => (Math.floor(i / 4) + (i % 4) * 17) % 256,
  );
  const out = new Float32Array(source.length);
  expect(convertRgbaPixels(colors, source, "srgb", "linear", out)).toBe(out);
  const normalized = Float32Array.from(source, (x) => x / 255);
  for (let i = 0; i < source.length; i++)
    expect(out[i]).toBeCloseTo(
      i % 4 === 3 ? normalized[i] : r187("SRGBToLinear"),
      6,
    );
  expect(
    convertRgbaPixels(
      colors,
      out,
      "linear",
      "srgb",
      new Uint8Array(out.length),
    ),
  ).toEqual(new Uint8Array(source));
});

it("can transform HDR input in place or across overlapping views", () => {
  const colors = new ColorManagement();
  const pixels = new Float64Array([-0.15, 2.6, 0.4, 0.75, 1.2, 0.03, 0.2, 1]);
  const separate = convertRgbaPixels(
    colors,
    pixels,
    "display-p3",
    "linear",
    new Float64Array(8),
  );
  expect(separate[1]).toBeGreaterThan(1);
  const overlap = new Float64Array(12);
  overlap.set(pixels);
  expect(
    convertRgbaPixels(
      colors,
      overlap.subarray(0, 8),
      "display-p3",
      "linear",
      overlap.subarray(4),
    ),
  ).toEqual(separate);
  expect(
    convertRgbaPixels(colors, pixels, "display-p3", "linear", pixels),
  ).toEqual(separate);
  const bytes = new Uint8Array(4);
  const floats = new Float32Array([-0.2, 2, 0.5, 0.25]);
  expect(convertRgbaPixels(colors, floats, "linear", "linear", bytes)).toEqual(
    new Uint8Array([0, 255, 128, 64]),
  );
});

it("checks layout and color definitions before writing", () => {
  const c = new ColorManagement(),
    out = new Uint8Array(4).fill(27);
  for (const input of [new Uint8Array(3), new Float32Array(8)])
    expect(() => convertRgbaPixels(c, input, "srgb", "linear", out)).toThrow(
      RangeError,
    );
  expect(() => convertRgbaPixels(c, out, "unknown", "linear", out)).toThrow(
    RangeError,
  );
  expect(Array.from(out)).toEqual([27, 27, 27, 27]);
});
