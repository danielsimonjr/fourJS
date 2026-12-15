import { it, expect } from "vitest";
import * as T from "three";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";

function load(texture) {
  const meta = { textures: {}, images: {} };
  const json = texture.toJSON(meta);
  return parseThreeTextureResources({
    textures: [json],
    images: Object.values(meta.images),
  });
}

it.each([
  [
    T.UnsignedShort4444Type,
    [0xf823, 0x09ce],
    [255, 136, 34, 51, 0, 153, 204, 238],
  ],
  [
    T.UnsignedShort5551Type,
    [0xfc01, 0x023e],
    [255, 132, 0, 255, 0, 66, 255, 0],
  ],
])(
  "expands packed r187 RGBA type %i in channel and row order",
  (type, words, bytes) => {
    const texture = new T.DataTexture(
      new Uint16Array(words),
      1,
      2,
      T.RGBAFormat,
      type,
    );
    expect(texture.image.data.byteLength).toBe(
      T.TextureUtils.getByteLength(1, 2, T.RGBAFormat, type),
    );
    for (const flip of [false, true]) {
      texture.flipY = flip;
      const loaded = load(texture);
      const native = loaded.resolveTexture(texture.uuid);
      expect(native.format).toBe("rgba8unorm");
      expect([...native.source.data]).toEqual(
        flip ? [...bytes.slice(4), ...bytes.slice(0, 4)] : bytes,
      );
      expect(writeThreeTexture(native).type).toBe(T.UnsignedByteType);
      loaded.dispose();
    }
    texture.dispose();
  },
);
it("rejects packed words missing the correct component width or texel count", () => {
  for (const data of [new Uint8Array(2), new Uint16Array(2)]) {
    const texture = new T.DataTexture(
      data,
      1,
      1,
      T.RGBAFormat,
      T.UnsignedShort5551Type,
    );
    expect(() => load(texture)).toThrow(/packed RGBA storage/);
    texture.dispose();
  }
});
it("expands r187 RGB input to opaque RGBA without changing RGB", () => {
  const texture = new T.DataTexture(
    Uint8Array.of(9, 5, 0, 17, 21, 255),
    2,
    1,
    T.RGBFormat,
  );
  const loaded = load(texture);
  expect([...loaded.resolveTexture(texture.uuid).source.data]).toEqual([
    9, 5, 0, 255, 17, 21, 255, 255,
  ]);
  loaded.dispose();
  texture.dispose();
});
it("retains each r187 mapping tag and image dimension on import and export", () => {
  const face = () => new T.DataTexture(new Uint8Array(4), 1, 1);
  for (const [cube, mappings] of [
    [true, [T.CubeReflectionMapping, T.CubeRefractionMapping]],
    [
      false,
      [
        T.UVMapping,
        T.EquirectangularReflectionMapping,
        T.EquirectangularRefractionMapping,
      ],
    ],
  ]) {
    for (const mapping of mappings) {
      const texture = cube
        ? new T.CubeTexture(Array.from({ length: 6 }, face))
        : face();
      texture.mapping = mapping;
      const loaded = load(texture);
      const native = loaded.resolveTexture(texture.uuid);
      expect(native.dimension).toBe(cube ? "cube" : "2d");
      const binding = loaded.bindings.get(texture.uuid);
      expect(writeThreeTexture(native, undefined, binding).mapping).toBe(
        texture.toJSON().mapping,
      );
      loaded.dispose();
      texture.dispose();
    }
  }
});
it.each([
  [T.LinearMipMapLinearFilter, T.LinearMipmapLinearFilter],
  [T.LinearMipMapNearestFilter, T.LinearMipmapNearestFilter],
  [T.NearestMipMapNearestFilter, T.NearestMipmapNearestFilter],
  [T.NearestMipMapLinearFilter, T.NearestMipmapLinearFilter],
])(
  "restores r187 legacy mip filter %i as the modern sampler identifier",
  (alias, modern) => {
    const texture = new T.DataTexture(new Uint8Array(4), 1, 1);
    texture.generateMipmaps = true;
    texture.minFilter = alias;
    const loaded = load(texture);
    expect(
      writeThreeTexture(loaded.resolveTexture(texture.uuid)).minFilter,
    ).toBe(modern);
    loaded.dispose();
    texture.dispose();
  },
);
