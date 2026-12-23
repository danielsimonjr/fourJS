import { expect, it } from "vitest";
import {
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

// The parameters are channel counts with r187 RedIntegerFormat,
// RGIntegerFormat and RGBIntegerFormat.
it.each([
  [1, 1029],
  [2, 1031],
  [3, 1032],
])(
  "preserves %i-channel integer images while widening storage to RGBA",
  (channels, format) => {
    for (const [type, ArrayType, storage] of [
      [1010, Int8Array, "rgba8sint"], // ByteType
      [1009, Uint8Array, "rgba8uint"], // UnsignedByteType
    ]) {
      const values = [255, 0, 128, 127, 19, 215, 45, 33, 99, 1, 30, 211];
      const data = ArrayType.from(values.slice(0, 4 * channels));
      for (const flip of [false, true]) {
        const name = `${channels} channels, type ${type}, flip ${flip}`;
        const { doc, uuid, texture } = reference(name);
        const resources = parseThreeTextureResources(doc);
        const native = resources.resolveTexture(uuid);
        const meta = { textures: {}, images: {} };
        const exported = writeThreeTexture(native, meta);
        const expanded = readByThree(reference, `${name}: export`, {
          textures: [exported],
          images: Object.values(meta.images),
        });
        try {
          expect(native.format).toBe(storage);
          expect(expanded.type).toBe(texture.type);
          expect(expanded.format).toBe(1033); // RGBAIntegerFormat
          expect(expanded.flipY).toBe(false);
          for (let i = 0; i < 4; i++) {
            // A two-pixel row changes places with its neighbor on a vertical flip.
            const j = (texture.flipY ? (i + 2) % 4 : i) * channels;
            const expected = [0, 0, 0, 1];
            for (let c = 0; c < channels; c++)
              expected[c] = texture.data[j + c];
            expect(expanded.data.slice(4 * i, 4 * i + 4)).toEqual(expected);
          }
        } finally {
          resources.dispose();
        }
      }
    }
  },
);

it("rejects truncated integer texels, wider components and incompatible samplers", () => {
  for (const name of [
    "3 of 4 bytes",
    "16-bit components",
    "linear minification",
  ]) {
    const doc = reference(name);
    expect(() => parseThreeTextureResources(doc)).toThrow(RangeError);
  }
});
