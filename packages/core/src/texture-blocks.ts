/** Native compressed texture storage shared by container import and GPU upload.
 * Vulkan's sRGB enum immediately follows its linear counterpart when present.
 */
function layout(vk: number, bytes: number, gl: number, glSrgb = 0, extent = 4) {
  return Object.freeze({ vk, bytes, gl, glSrgb, extent });
}
/** Native Vulkan formats, WebGL internal formats and storage footprints. */
export const textureBlockLayouts = Object.freeze({
  "bc7-rgba-unorm": layout(145, 16, 0x8e8c, 0x8e8d),
  "etc2-rgba8unorm": layout(151, 16, 0x9278, 0x9279),
  "astc-4x4-unorm": layout(157, 16, 0x93b0, 0x93d0),
  "bc1-rgba-unorm": layout(133, 8, 0x83f1, 0x8c4d),
  "bc2-rgba-unorm": layout(135, 16, 0x83f2, 0x8c4e),
  "bc3-rgba-unorm": layout(137, 16, 0x83f3, 0x8c4f),
  "bc4-r-unorm": layout(139, 8, 0x8dbb),
  "bc4-r-snorm": layout(140, 8, 0x8dbc),
  "bc5-rg-unorm": layout(141, 16, 0x8dbd),
  "bc5-rg-snorm": layout(142, 16, 0x8dbe),
  "bc6h-rgb-ufloat": layout(143, 16, 0x8e8f),
  "bc6h-rgb-float": layout(144, 16, 0x8e8e),
  "etc2-rgb8unorm": layout(147, 8, 0x9274, 0x9275),
  "etc2-rgb8a1unorm": layout(149, 8, 0x9276, 0x9277),
  "eac-r11unorm": layout(153, 8, 0x9270),
  "eac-r11snorm": layout(154, 8, 0x9271),
  "eac-rg11unorm": layout(155, 16, 0x9272),
  "eac-rg11snorm": layout(156, 16, 0x9273),
  "astc-6x6-unorm": layout(165, 16, 0x93b4, 0x93d4, 6),
});
/** A native block-compressed 2D texture format. */
export type TextureBlockFormat = keyof typeof textureBlockLayouts;
