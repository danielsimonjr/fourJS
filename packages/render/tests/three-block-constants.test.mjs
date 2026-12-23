import { it, expect } from "vitest";
import {
  compressedLevelBytes,
  registerExtendedTextureFormats,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  ["RGB_S3TC_DXT1_Format", "bc1-rgba-unorm"],
  ["RGBA_S3TC_DXT1_Format", "bc1-rgba-unorm"],
  ["RGBA_S3TC_DXT3_Format", "bc2-rgba-unorm"],
  ["RGBA_S3TC_DXT5_Format", "bc3-rgba-unorm"],
  ["RGB_ETC2_Format", "etc2-rgb8unorm"],
  ["RGBA_ETC2_EAC_Format", "etc2-rgba8unorm"],
  ["R11_EAC_Format", "eac-r11unorm"],
  ["SIGNED_R11_EAC_Format", "eac-r11snorm"],
  ["RG11_EAC_Format", "eac-rg11unorm"],
  ["SIGNED_RG11_EAC_Format", "eac-rg11snorm"],
  ["RGBA_ASTC_4x4_Format", "astc-4x4-unorm"],
  ["RGBA_ASTC_5x4_Format", "astc-5x4-unorm"],
  ["RGBA_ASTC_5x5_Format", "astc-5x5-unorm"],
  ["RGBA_ASTC_6x5_Format", "astc-6x5-unorm"],
  ["RGBA_ASTC_6x6_Format", "astc-6x6-unorm"],
  ["RGBA_ASTC_8x5_Format", "astc-8x5-unorm"],
  ["RGBA_ASTC_8x6_Format", "astc-8x6-unorm"],
  ["RGBA_ASTC_8x8_Format", "astc-8x8-unorm"],
  ["RGBA_ASTC_10x5_Format", "astc-10x5-unorm"],
  ["RGBA_ASTC_10x6_Format", "astc-10x6-unorm"],
  ["RGBA_ASTC_10x8_Format", "astc-10x8-unorm"],
  ["RGBA_ASTC_10x10_Format", "astc-10x10-unorm"],
  ["RGBA_ASTC_12x10_Format", "astc-12x10-unorm"],
  ["RGBA_ASTC_12x12_Format", "astc-12x12-unorm"],
  ["RGBA_BPTC_Format", "bc7-rgba-unorm"],
  ["RGB_BPTC_SIGNED_Format", "bc6h-rgb-float"],
  ["RGB_BPTC_UNSIGNED_Format", "bc6h-rgb-ufloat"],
  ["RED_RGTC1_Format", "bc4-r-unorm"],
  ["SIGNED_RED_RGTC1_Format", "bc4-r-snorm"],
  ["RED_GREEN_RGTC2_Format", "bc5-rg-unorm"],
  ["SIGNED_RED_GREEN_RGTC2_Format", "bc5-rg-snorm"],
])("matches recorded r187 %s mip footprints for %s", (format, native) => {
  registerExtendedTextureFormats();
  // Include partial edge blocks, non-square layouts and the single-block mip tail.
  const sizes = [
    [1, 1],
    [7, 5],
    [12, 13],
    [56, 90],
    [120, 60],
  ];
  expect(sizes.map(([w, h]) => compressedLevelBytes(w, h, native))).toEqual(
    reference(format),
  );
});
