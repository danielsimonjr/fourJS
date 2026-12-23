import { it, expect } from "vitest";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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

it.each([
  [
    1017, // UnsignedShort4444Type
    [0xf823, 0x09ce],
    [255, 136, 34, 51, 0, 153, 204, 238],
  ],
  [
    1018, // UnsignedShort5551Type
    [0xfc01, 0x023e],
    [255, 132, 0, 255, 0, 66, 255, 0],
  ],
])(
  "expands packed r187 RGBA type %i in channel and row order",
  (type, words, bytes) => {
    for (const flip of [false, true]) {
      const doc = dataTexture(new Uint16Array(words), 1, 2, {
        type,
        flipY: flip,
      });
      const loaded = parseThreeTextureResources(doc);
      const native = loaded.resolveTexture(doc.textures[0].uuid);
      expect(native.format).toBe("rgba8unorm");
      expect([...native.source.data]).toEqual(
        flip ? [...bytes.slice(4), ...bytes.slice(0, 4)] : bytes,
      );
      expect(writeThreeTexture(native).type).toBe(1009); // UnsignedByteType
      loaded.dispose();
    }
  },
);
it("rejects packed words missing the correct component width or texel count", () => {
  for (const data of [new Uint8Array(2), new Uint16Array(2)]) {
    const doc = dataTexture(data, 1, 1, { type: 1018 }); // UnsignedShort5551Type
    expect(() => parseThreeTextureResources(doc)).toThrow(
      /packed RGBA storage/,
    );
  }
});
it("expands r187 RGB input to opaque RGBA without changing RGB", () => {
  const doc = dataTexture(Uint8Array.of(9, 5, 0, 17, 21, 255), 2, 1, {
    format: 1022, // RGBFormat
  });
  const loaded = parseThreeTextureResources(doc);
  expect([...loaded.resolveTexture(doc.textures[0].uuid).source.data]).toEqual([
    9, 5, 0, 255, 17, 21, 255, 255,
  ]);
  loaded.dispose();
});
it("retains each r187 mapping tag and image dimension on import and export", () => {
  for (const [cube, mappings] of [
    [true, [301, 302]], // CubeReflectionMapping, CubeRefractionMapping
    // UVMapping, EquirectangularReflectionMapping, EquirectangularRefractionMapping
    [false, [300, 303, 304]],
  ]) {
    for (const mapping of mappings) {
      const doc = cube
        ? reference("CubeTexture document")
        : dataTexture(new Uint8Array(4), 1, 1);
      const texture = doc.textures[0];
      texture.mapping = mapping;
      const loaded = parseThreeTextureResources(doc);
      const native = loaded.resolveTexture(texture.uuid);
      expect(native.dimension).toBe(cube ? "cube" : "2d");
      const binding = loaded.bindings.get(texture.uuid);
      expect(writeThreeTexture(native, undefined, binding).mapping).toBe(
        mapping,
      );
      loaded.dispose();
    }
  }
});
it.each([
  1008, // LinearMipMapLinearFilter
  1007, // LinearMipMapNearestFilter
  1004, // NearestMipMapNearestFilter
  1005, // NearestMipMapLinearFilter
])(
  "restores r187 legacy mip filter %i as the modern sampler identifier",
  (filter) => {
    // r187 gives the legacy MipMap and modern Mipmap names the same number.
    const doc = dataTexture(new Uint8Array(4), 1, 1, {
      generateMipmaps: true,
      minFilter: filter,
    });
    const loaded = parseThreeTextureResources(doc);
    expect(
      writeThreeTexture(loaded.resolveTexture(doc.textures[0].uuid)).minFilter,
    ).toBe(filter);
    loaded.dispose();
  },
);
