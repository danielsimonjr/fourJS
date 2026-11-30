import { installTextureBlockLayouts } from "./texture-blocks.js";
const extended = {
  "bc1-rgba-unorm": [
    133,
    8,
    4,
    0x83f1,
    0x8c4d,
    "WEBGL_compressed_texture_s3tc",
    "WEBGL_compressed_texture_s3tc_srgb",
  ],
  "bc2-rgba-unorm": [
    135,
    16,
    4,
    0x83f2,
    0x8c4e,
    "WEBGL_compressed_texture_s3tc",
    "WEBGL_compressed_texture_s3tc_srgb",
  ],
  "bc3-rgba-unorm": [
    137,
    16,
    4,
    0x83f3,
    0x8c4f,
    "WEBGL_compressed_texture_s3tc",
    "WEBGL_compressed_texture_s3tc_srgb",
  ],
  "bc4-r-unorm": [139, 8, 4, 0x8dbb, 0x0, "EXT_texture_compression_rgtc"],
  "bc4-r-snorm": [140, 8, 4, 0x8dbc, 0x0, "EXT_texture_compression_rgtc"],
  "bc5-rg-unorm": [141, 16, 4, 0x8dbd, 0x0, "EXT_texture_compression_rgtc"],
  "bc5-rg-snorm": [142, 16, 4, 0x8dbe, 0x0, "EXT_texture_compression_rgtc"],
  "bc6h-rgb-ufloat": [143, 16, 4, 0x8e8f, 0x0, "EXT_texture_compression_bptc"],
  "bc6h-rgb-float": [144, 16, 4, 0x8e8e, 0x0, "EXT_texture_compression_bptc"],
  "etc2-rgb8unorm": [147, 8, 4, 0x9274, 0x9275, "WEBGL_compressed_texture_etc"],
  "etc2-rgb8a1unorm": [
    149,
    8,
    4,
    0x9276,
    0x9277,
    "WEBGL_compressed_texture_etc",
  ],
  "eac-r11unorm": [153, 8, 4, 0x9270, 0x0, "WEBGL_compressed_texture_etc"],
  "eac-r11snorm": [154, 8, 4, 0x9271, 0x0, "WEBGL_compressed_texture_etc"],
  "eac-rg11unorm": [155, 16, 4, 0x9272, 0x0, "WEBGL_compressed_texture_etc"],
  "eac-rg11snorm": [156, 16, 4, 0x9273, 0x0, "WEBGL_compressed_texture_etc"],
  "astc-6x6-unorm": [
    165,
    16,
    6,
    0x93b4,
    0x93d4,
    "WEBGL_compressed_texture_astc",
  ],
} as const;
/** Enables additional native BC, EAC, ETC2 and ASTC formats before texture creation or capability lookup. */
export function registerExtendedTextureFormats(): void {
  installTextureBlockLayouts(extended);
}
