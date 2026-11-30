/** Native GPU block footprint and format identifiers. A zero sRGB enum identifies a linear-only format. */
export type TextureBlockLayout = readonly [
  vk: number,
  bytes: number,
  blockWidth: number,
  gl: number,
  glSrgb: number,
  extension: string,
  srgbExtension?: string,
  blockHeight?: number,
];
const registry = {
  __proto__: null,
  "bc7-rgba-unorm": [
    145,
    16,
    4,
    0x8e8c,
    0x8e8d,
    "EXT_texture_compression_bptc",
  ],
  "etc2-rgba8unorm": [
    151,
    16,
    4,
    0x9278,
    0x9279,
    "WEBGL_compressed_texture_etc",
  ],
  "astc-4x4-unorm": [
    157,
    16,
    4,
    0x93b0,
    0x93d0,
    "WEBGL_compressed_texture_astc",
  ],
} as Partial<Record<TextureBlockFormat, TextureBlockLayout>>;
/** Installs optional layout descriptors without loading their tables into other consumers. */
export function installTextureBlockLayouts(
  extra: Readonly<Partial<Record<TextureBlockFormat, TextureBlockLayout>>>,
): void {
  Object.assign(registry, extra);
}
/** Active texture formats, indexed by their native engine name. */
export const textureBlockLayouts: Readonly<typeof registry> = registry;
/** A native block-compressed 2D texture format. */
export type TextureBlockFormat =
  | "bc7-rgba-unorm"
  | "etc2-rgba8unorm"
  | "astc-4x4-unorm"
  | "bc1-rgba-unorm"
  | "bc2-rgba-unorm"
  | "bc3-rgba-unorm"
  | "bc4-r-unorm"
  | "bc4-r-snorm"
  | "bc5-rg-unorm"
  | "bc5-rg-snorm"
  | "bc6h-rgb-ufloat"
  | "bc6h-rgb-float"
  | "etc2-rgb8unorm"
  | "etc2-rgb8a1unorm"
  | "eac-r11unorm"
  | "eac-r11snorm"
  | "eac-rg11unorm"
  | "eac-rg11snorm"
  | "astc-6x6-unorm"
  | "astc-5x4-unorm"
  | "astc-5x5-unorm"
  | "astc-6x5-unorm"
  | "astc-8x5-unorm"
  | "astc-8x6-unorm"
  | "astc-8x8-unorm"
  | "astc-10x5-unorm"
  | "astc-10x6-unorm"
  | "astc-10x8-unorm"
  | "astc-10x10-unorm"
  | "astc-12x10-unorm"
  | "astc-12x12-unorm";
