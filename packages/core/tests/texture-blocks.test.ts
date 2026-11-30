import { expect, it } from "vitest";
import { textureBlockLayouts } from "../src/texture-blocks.js";
import { registerExtendedTextureFormats } from "../src/extended-texture-blocks.js";
it("registers optional native GPU block footprints once and preserves the built-in descriptors", () => {
  const builtin = textureBlockLayouts["bc7-rgba-unorm"];
  expect(Object.keys(textureBlockLayouts)).toHaveLength(3);
  registerExtendedTextureFormats();
  expect(textureBlockLayouts["astc-6x6-unorm"]?.slice(0, 3)).toEqual([
    165, 16, 6,
  ]);
  expect(textureBlockLayouts["bc4-r-snorm"]?.slice(0, 5)).toEqual([
    140, 8, 4, 0x8dbc, 0,
  ]);
  expect(textureBlockLayouts["bc1-rgba-unorm"]?.[6]).toBe(
    "WEBGL_compressed_texture_s3tc_srgb",
  );
  const signed = textureBlockLayouts["bc6h-rgb-float"];
  registerExtendedTextureFormats();
  expect(textureBlockLayouts["bc6h-rgb-float"]).toBe(signed);
  expect(textureBlockLayouts["bc7-rgba-unorm"]).toBe(builtin);
});
