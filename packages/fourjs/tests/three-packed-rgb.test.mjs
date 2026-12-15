import { it, expect } from "vitest";
import * as T from "three";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";

function documentFor(texture) {
  const meta = { textures: {}, images: {} };
  const record = texture.toJSON(meta);
  return { textures: [record], images: Object.values(meta.images) };
}

it.each([
  [
    T.UnsignedInt5999Type,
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
    T.UnsignedInt101111Type,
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
    const texture = new T.DataTexture(data, 1, 4, T.RGBFormat, type);
    expect(data.byteLength).toBe(
      T.TextureUtils.getByteLength(1, 4, texture.format, type),
    );
    for (const flip of [false, true]) {
      texture.flipY = flip;
      const loaded = parseThreeTextureResources(documentFor(texture));
      try {
        const native = loaded.resolveTexture(texture.uuid);
        expect(native.format).toBe("rgba16float");
        const rows = [[0, 0, 0, 1], ...expected];
        if (flip) rows.reverse();
        const samples = new Uint16Array(native.source.data.buffer);
        expect(Array.from(samples, T.DataUtils.fromHalfFloat)).toEqual(
          rows.flat(),
        );
        expect(writeThreeTexture(native)).toMatchObject({
          format: T.RGBAFormat,
          type: T.HalfFloatType,
        });
      } finally {
        loaded.dispose();
      }
    }
    texture.dispose();
  },
);

it("keeps the packed interpretation local to each texture sharing the same image", () => {
  const texture = new T.DataTexture(
    Uint32Array.of(1),
    1,
    1,
    T.RGBFormat,
    T.UnsignedInt5999Type,
  );
  const doc = documentFor(texture);
  doc.textures.push({
    ...doc.textures[0],
    uuid: "second",
    type: T.UnsignedInt101111Type,
  });
  const resources = parseThreeTextureResources(doc);
  try {
    const red = (id) =>
      T.DataUtils.fromHalfFloat(
        new Uint16Array(resources.resolveTexture(id).source.data.buffer)[0],
      );
    expect(red(texture.uuid)).toBe(2 ** -24);
    expect(red("second")).toBe(2 ** -20);
  } finally {
    resources.dispose();
    texture.dispose();
  }
});

it("preserves alpha byte samples in the alpha channel with zero RGB", () => {
  const bytes = Uint8Array.of(0, 127, 200, 255);
  const texture = new T.DataTexture(
    bytes,
    2,
    2,
    T.AlphaFormat,
    T.UnsignedByteType,
  );
  expect(
    T.TextureUtils.getByteLength(2, 2, T.AlphaFormat, T.UnsignedByteType),
  ).toBe(bytes.byteLength);
  texture.flipY = true;
  const loaded = parseThreeTextureResources(documentFor(texture));
  try {
    const native = loaded.resolveTexture(texture.uuid);
    expect(native.format).toBe("rgba8unorm");
    expect([...native.source.data]).toEqual([
      0, 0, 0, 200, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 127,
    ]);
  } finally {
    loaded.dispose();
    texture.dispose();
  }
});

it("rejects nonfinite packed channels and mismatched formats, types and lengths", () => {
  const image = new T.DataTexture(
    Uint32Array.of(0),
    1,
    1,
    T.RGBFormat,
    T.UnsignedInt101111Type,
  );
  const doc = documentFor(image),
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
  doc.textures[0].type = T.UnsignedIntType;
  expect(() => parseThreeTextureResources(doc)).toThrow(/packed RGB/);
  doc.textures[0].type = T.UnsignedInt5999Type;
  doc.textures[0].format = T.RGBAFormat;
  expect(() => parseThreeTextureResources(doc)).toThrow(/packed RGB/);
  image.dispose();
  const alpha = new T.DataTexture(
    new Uint8Array(2),
    1,
    1,
    T.AlphaFormat,
    T.UnsignedByteType,
  );
  expect(() => parseThreeTextureResources(documentFor(alpha))).toThrow(
    /alpha storage/,
  );
  alpha.dispose();
});
