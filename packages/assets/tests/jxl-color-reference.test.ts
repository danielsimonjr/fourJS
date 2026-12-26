import { readFileSync } from "node:fs";
import { decodeFloat16 } from "@fourjs/core";
import { expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { decodeJxl } from "../src/jxl-decode.js";
import { frameDimensions, readFrameHeader } from "../src/jxl-frame-header.js";
import { readImageHeader } from "../src/jxl-image-header.js";
import { createJxlLoader } from "../src/jxl.js";

// Native libjxl 0.11.2 float32 RGBA, top down, converted to linear sRGB by
// libjxl_cms. See fixtures/jxl/README.md for the reference settings.
const references = [
  [
    "linear-rgba",
    2,
    [4, 0.25, 0.5, 1, 0.5, 2, 1, 0.5, 0.125, 0.5, 2, 1, 1, 0.75, 0.375, 1],
  ],
  [
    "linear-p3",
    1,
    [
      2.45000291, -0.08419195, -0.03924047, 1, -0.22493976, 1.04204166,
      -0.07863022, 0.25,
    ],
  ],
  [
    "rec2020-hlg",
    2,
    [
      0.24975715, 0.24972801, 0.24974018, 1, 1.00082188, 1.00070517, 1.00075398,
      1, 4.92646542, 4.9258908, 4.92613128, 1, 0.04732013, 0.0473146,
      0.04731691, 1,
    ],
  ],
  [
    "rec2020-pq",
    2,
    [
      0.45443848, 0.45438545, 0.45440761, 1, 4.84456937, 4.84400415, 4.84424051,
      1, 49.26460717, 49.25886105, 49.26126579, 1, 0.0254004, 0.02539744,
      0.02539868, 1,
    ],
  ],
] as const;

for (const [name, height, reference] of references) {
  it(`matches libjxl on every ${name} channel before half-float packing`, () => {
    const image = decodeJxl(
      readFileSync(new URL(`./fixtures/jxl/${name}.jxl`, import.meta.url)),
    );
    expect([image.width, image.height, image.data.length]).toEqual([
      2,
      height,
      reference.length,
    ]);
    reference.forEach((value, i) => {
      if (i % 4 === 3) expect(image.data[i]).toBe(value);
      else
        expect(Math.abs(image.data[i] - value)).toBeLessThan(
          0.0001 * Math.max(1, Math.abs(value)),
        );
    });
  });
}

// Original three-group modular fixture. Write the colors below in row-major
// order to bars.raw, then use the two FFmpeg commands in fixtures/jxl/README.md.
const bars =
  "/woQgEAEWAkICBAA9AAAAEAMxEADSygkxrUUFEyBwgsWSE/yY4yMwfExePj4FxADIBD9D4/dBCS+rX7k/ZLLmdr7W7v+oVaE3Z/f5dXH/IEAAGMpiSUE23ahoTv4oW2muCgdVwDp70An6soesnpCSOF4LBQ9Gw10cyQhl1ypjydC0wcDGJWeUc7R2+Gd/cTEm+b4eaJQ5pBK0AkzBSqmrbL432EuOs4i8W3qfHfAly6LqccKcynYBsBSdFqQFawwBA==";
const colors = [
  [0, 0, 0, 0],
  [255, 32, 0, 1],
  [8, 200, 16, 64],
  [13, 5, 255, 127],
  [0, 12, 144, 220],
  [214, 255, 80, 255],
];

it("preserves straight RGBA and row order across both 256-pixel group boundaries", async () => {
  const bytes = Uint8Array.from(Buffer.from(bars, "base64"));
  const reader = new JxlBitReader(bytes);
  const header = readImageHeader(reader);
  expect(frameDimensions(readFrameHeader(reader, header))).toMatchObject({
    groupDim: 256,
    numGroups: 3,
  });
  const image = await createJxlLoader({ decoder: "portable" }).load(
    new Response(bytes),
    "bars.jxl",
  );
  expect([image.width, image.height]).toEqual([545, 3]);
  const half = new Uint16Array(
    image.data.buffer,
    image.data.byteOffset,
    image.data.byteLength / 2,
  );
  const actual = new Uint8Array(545 * 3 * 4);
  const expected = new Uint8Array(actual.length);
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 545; x++) {
      const top = 4 * (545 * y + x);
      expected.set(colors[(Math.floor(x / 17) + y) % 6], top);
      for (let c = 0; c < 4; c++) {
        const v = decodeFloat16(half[4 * (545 * (2 - y) + x) + c]);
        const code =
          c === 3
            ? v
            : v <= 0.0031308
              ? 12.92 * v
              : 1.055 * v ** (1 / 2.4) - 0.055;
        actual[top + c] = Math.round(code * 255);
      }
    }
  expect(actual).toEqual(expected);
});
