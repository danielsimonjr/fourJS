import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";

afterEach(() => vi.unstubAllGlobals());

function tables(source) {
  const meta = { textures: {}, images: {} };
  return {
    textures: [source.toJSON(meta)],
    images: Object.values(meta.images),
  };
}

function reload(doc) {
  const loader = new T.ObjectLoader();
  return loader.parseTextures(doc.textures, loader.parseImages(doc.images))[
    doc.textures[0].uuid
  ];
}

it.each([
  [1, T.RedIntegerFormat],
  [2, T.RGIntegerFormat],
  [3, T.RGBIntegerFormat],
])(
  "preserves %i-channel integer images while widening storage to RGBA",
  (channels, format) => {
    vi.stubGlobal("HTMLImageElement", class {});
    for (const [type, ArrayType, storage] of [
      [T.ByteType, Int8Array, "rgba8sint"],
      [T.UnsignedByteType, Uint8Array, "rgba8uint"],
    ]) {
      const values = [255, 0, 128, 127, 19, 215, 45, 33, 99, 1, 30, 211];
      const data = ArrayType.from(values.slice(0, 4 * channels));
      const source = new T.DataTexture(data, 2, 2, format, type);
      for (const flip of [false, true]) {
        source.flipY = flip;
        const doc = tables(source);
        const reference = reload(doc);
        const resources = parseThreeTextureResources(doc);
        const native = resources.resolveTexture(source.uuid);
        const meta = { textures: {}, images: {} };
        const exported = writeThreeTexture(native, meta);
        const expanded = reload({
          textures: [exported],
          images: Object.values(meta.images),
        });
        try {
          expect(reference.format).toBe(format);
          expect(native.format).toBe(storage);
          expect(expanded.type).toBe(reference.type);
          expect(expanded.format).toBe(T.RGBAIntegerFormat);
          expect(expanded.flipY).toBe(false);
          for (let i = 0; i < 4; i++) {
            // A two-pixel row changes places with its neighbor on a vertical flip.
            const j = (reference.flipY ? (i + 2) % 4 : i) * channels;
            const expected = [0, 0, 0, 1];
            for (let c = 0; c < channels; c++)
              expected[c] = reference.image.data[j + c];
            expect([...expanded.image.data.subarray(4 * i, 4 * i + 4)]).toEqual(
              expected,
            );
          }
        } finally {
          expanded.dispose();
          resources.dispose();
          reference.dispose();
        }
      }
      source.dispose();
    }
  },
);

it("rejects truncated integer texels, wider components and incompatible samplers", () => {
  for (const data of [
    new Uint8Array(3),
    new Uint16Array(4),
    new Uint8Array(4),
  ]) {
    const source = new T.DataTexture(
      data,
      2,
      1,
      T.RGIntegerFormat,
      data instanceof Uint16Array ? T.UnsignedShortType : T.UnsignedByteType,
    );
    if (data instanceof Uint8Array && data.length === 4)
      source.minFilter = T.LinearFilter;
    expect(() => parseThreeTextureResources(tables(source))).toThrow(
      RangeError,
    );
    source.dispose();
  }
});
