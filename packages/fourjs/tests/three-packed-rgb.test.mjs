import { it, expect } from "vitest";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// three r187 texture constants
const UnsignedByteType = 1009;
const UnsignedIntType = 1014;
const HalfFloatType = 1016;
const AlphaFormat = 1021;
const RGBFormat = 1022;
const RGBAFormat = 1023;
const UnsignedInt101111Type = 35899;
const UnsignedInt5999Type = 35902;

/** The document r187 writes for new DataTexture(data, width, height) with these fields. */
function dataTexture(data, width, height, fields) {
  const texture = { ...reference("DataTexture record"), ...fields };
  return {
    textures: [texture],
    images: [
      {
        uuid: texture.image,
        url: {
          data: Array.from(data),
          width,
          height,
          type: data.constructor.name,
        },
      },
    ],
  };
}

/** Decode finite binary16 bits. */
function fromHalfFloat(bits) {
  const exponent = (bits >> 10) & 31,
    mantissa = bits & 1023,
    sign = bits & 0x8000 ? -1 : 1;
  return exponent
    ? sign * (1 + mantissa / 1024) * 2 ** (exponent - 15)
    : sign * mantissa * 2 ** -24;
}

it.each([
  [
    UnsignedInt5999Type,
    [
      1 + 2 * 2 ** 9 + 3 * 2 ** 18,
      16 * 2 ** 27 + 256 + 128 * 2 ** 9 + 64 * 2 ** 18,
      0xffffffff,
    ],
    [
      [2 ** -24, 2 ** -23, 3 * 2 ** -24, 1],
      [1, 0.5, 0.25, 1],
      [65408, 65408, 65408, 1],
    ],
  ],
  [
    UnsignedInt101111Type,
    [
      1 + 2 ** 11 + 2 ** 22,
      15 * 64 + 32 + 14 * 64 * 2 ** 11 + 16 * 32 * 2 ** 22,
      1983 + 1983 * 2 ** 11 + 991 * 2 ** 22,
    ],
    [
      [2 ** -20, 2 ** -20, 2 ** -19, 1],
      [1.5, 0.5, 2, 1],
      [65024, 65024, 64512, 1],
    ],
  ],
])(
  "expands r187 packed RGB type %i exactly across zero, subnormal, normal and maximum components",
  (type, words, expected) => {
    const data = Uint32Array.of(0, ...words);
    for (const flip of [false, true]) {
      const doc = dataTexture(data, 1, 4, {
        format: RGBFormat,
        type,
        flipY: flip,
      });
      const loaded = parseThreeTextureResources(doc);
      try {
        const native = loaded.resolveTexture(doc.textures[0].uuid);
        expect(native.format).toBe("rgba16float");
        const rows = [[0, 0, 0, 1], ...expected];
        if (flip) rows.reverse();
        const samples = new Uint16Array(native.source.data.buffer);
        expect(Array.from(samples, fromHalfFloat)).toEqual(rows.flat());
        expect(writeThreeTexture(native)).toMatchObject({
          format: RGBAFormat,
          type: HalfFloatType,
        });
      } finally {
        loaded.dispose();
      }
    }
  },
);

it("keeps the packed interpretation local to each texture sharing the same image", () => {
  const doc = dataTexture(Uint32Array.of(1), 1, 1, {
    format: RGBFormat,
    type: UnsignedInt5999Type,
  });
  doc.textures.push({
    ...doc.textures[0],
    uuid: "second",
    type: UnsignedInt101111Type,
  });
  const resources = parseThreeTextureResources(doc);
  try {
    const red = (id) =>
      fromHalfFloat(
        new Uint16Array(resources.resolveTexture(id).source.data.buffer)[0],
      );
    expect(red(doc.textures[0].uuid)).toBe(2 ** -24);
    expect(red("second")).toBe(2 ** -20);
  } finally {
    resources.dispose();
  }
});

it("preserves alpha byte samples in the alpha channel with zero RGB", () => {
  const bytes = Uint8Array.of(0, 127, 200, 255);
  const doc = dataTexture(bytes, 2, 2, {
    format: AlphaFormat,
    type: UnsignedByteType,
    flipY: true,
  });
  const loaded = parseThreeTextureResources(doc);
  try {
    const native = loaded.resolveTexture(doc.textures[0].uuid);
    expect(native.format).toBe("rgba8unorm");
    expect([...native.source.data]).toEqual([
      0, 0, 0, 200, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 127,
    ]);
  } finally {
    loaded.dispose();
  }
});

it("rejects nonfinite packed channels and mismatched formats, types and lengths", () => {
  const doc = dataTexture(Uint32Array.of(0), 1, 1, {
      format: RGBFormat,
      type: UnsignedInt101111Type,
    }),
    pixels = doc.images[0].url;
  for (const values of [
    [1984],
    [1985 * 2 ** 11],
    [992 * 2 ** 22],
    [-1],
    [2 ** 32],
    [1.2],
    [0, 0],
  ]) {
    pixels.data = values;
    expect(() => parseThreeTextureResources(doc)).toThrow(/packed RGB/);
  }
  pixels.data = [0];
  doc.textures[0].type = UnsignedIntType;
  expect(() => parseThreeTextureResources(doc)).toThrow(/packed RGB/);
  doc.textures[0].type = UnsignedInt5999Type;
  doc.textures[0].format = RGBAFormat;
  expect(() => parseThreeTextureResources(doc)).toThrow(/packed RGB/);
  const alpha = dataTexture(new Uint8Array(2), 1, 1, {
    format: AlphaFormat,
    type: UnsignedByteType,
  });
  expect(() => parseThreeTextureResources(alpha)).toThrow(/alpha storage/);
});
