import { textureBlockLayouts } from "@fourjs/core";
import * as C from "./constants.js";
import { NoColorSpace, SRGBColorSpace, UnsignedByteType } from "./texture.js";
import { blockTextureFormat } from "./texture-utils.js";

const fields = [
  "UNSIGNED_BYTE",
  "BYTE",
  "SHORT",
  "UNSIGNED_SHORT",
  "INT",
  "UNSIGNED_INT",
  "FLOAT",
  "HALF_FLOAT",
  "UNSIGNED_SHORT_4_4_4_4",
  "UNSIGNED_SHORT_5_5_5_1",
  null,
  "UNSIGNED_INT_24_8",
  "ALPHA",
  "RGB",
  "RGBA",
  null,
  null,
  "DEPTH_COMPONENT",
  "DEPTH_STENCIL",
  "RED",
  "RED_INTEGER",
  "RG",
  "RG_INTEGER",
  "RGB_INTEGER",
  "RGBA_INTEGER",
] as const;

/** Convert a compatibility pixel type or format to a supported WebGL 2 enum. */
export function WebGLUtils(
  gl: object,
  extensions: { get(name: string): unknown },
) {
  function convert(value: number, colorSpace = NoColorSpace): number | null {
    if (!Number.isSafeInteger(value)) return null;
    const field =
      value === C.UnsignedInt5999Type
        ? "UNSIGNED_INT_5_9_9_9_REV"
        : value === C.UnsignedInt101111Type
          ? "UNSIGNED_INT_10F_11F_11F_REV"
          : fields[value - UnsignedByteType];
    if (field) {
      const token: unknown = Reflect.get(gl, field);
      return typeof token === "number" ? token : null;
    }
    if (
      value >= C.RGB_PVRTC_4BPPV1_Format &&
      value <= C.RGBA_PVRTC_2BPPV1_Format
    )
      return extensions.get("WEBGL_compressed_texture_pvrtc") ? value : null;
    if (value === C.RGB_ETC1_Format)
      return extensions.get("WEBGL_compressed_texture_etc1") ? value : null;
    const format = blockTextureFormat(value);
    if (!format) return null;
    const [, , , linear, srgb, extension, srgbExtension] =
      textureBlockLayouts[format]!;
    const encoded = colorSpace === SRGBColorSpace && srgb !== 0;
    if (!extensions.get(encoded && srgbExtension ? srgbExtension : extension))
      return null;
    if (value === C.RGB_S3TC_DXT1_Format) return encoded ? 0x8c4c : value;
    return encoded ? srgb : linear;
  }
  return { convert };
}
