import {
  registerExtendedTextureFormats,
  textureBlockLayouts,
  type TextureBlockFormat,
} from "@fourjs/core";
import { fitTextureUv } from "@fourjs/materials";
import { compressedLevelBytes } from "@fourjs/render";
import * as C from "./constants.js";
import {
  RedFormat,
  RGFormat,
  RGBFormat,
  RGBAFormat,
  UnsignedByteType,
  type Texture,
} from "./texture.js";

function fit<T extends Texture>(
  texture: T,
  aspect: number,
  mode: "contain" | "cover" | "fill",
): T {
  const source = mode === "fill" || !texture.image ? undefined : texture;
  const { repeat, offset } = fitTextureUv(source, aspect, mode);
  texture.repeat.set(...repeat!);
  texture.offset.set(...offset!);
  return texture;
}

// Use the same block dimensions as native uploads, including rectangular
// ASTC footprints. Install the optional table only for compressed queries.
let blockNames: Map<number, TextureBlockFormat> | undefined;
/** Map the recorded texture identifier to the registered native block layout. */
export function blockTextureFormat(format: number) {
  if (!blockNames) {
    registerExtendedTextureFormats();
    blockNames = new Map();
    for (const name of Object.keys(
      textureBlockLayouts,
    ) as TextureBlockFormat[]) {
      const layout = textureBlockLayouts[name]!;
      blockNames.set(layout[3], name);
      if (layout[4]) blockNames.set(layout[4], name);
    }
    blockNames.set(C.RGB_S3TC_DXT1_Format, "bc1-rgba-unorm");
    blockNames.set(C.RGB_ETC1_Format, "etc2-rgb8unorm");
  }
  return blockNames.get(format);
}

function channels(format: number) {
  switch (format) {
    case C.AlphaFormat:
    case C.DepthFormat:
    case RedFormat:
    case C.RedIntegerFormat:
      return 1;
    case RGFormat:
    case C.RGIntegerFormat:
      return 2;
    case RGBFormat:
    case C.RGBIntegerFormat:
      return 3;
    case RGBAFormat:
    case C.RGBAIntegerFormat:
      return 4;
    default:
      throw new RangeError("Unknown texture format.");
  }
}
function texelBytes(format: number, type: number) {
  switch (type) {
    case UnsignedByteType:
    case C.ByteType:
      return channels(format);
    case C.ShortType:
    case C.UnsignedShortType:
    case C.HalfFloatType:
      return 2 * channels(format);
    case C.IntType:
    case C.UnsignedIntType:
    case C.FloatType:
      return 4 * channels(format);
    case C.UnsignedShort4444Type:
    case C.UnsignedShort5551Type:
      if (format === RGBAFormat) return 2;
      break;
    case C.UnsignedInt248Type:
      if (format === C.DepthStencilFormat) return 4;
      break;
    case C.UnsignedInt101111Type:
    case C.UnsignedInt5999Type:
      if (format === RGBFormat) return 4;
      break;
  }
  throw new RangeError(
    "Unsupported texture type or packed format combination.",
  );
}

function levelBytes(
  width: number,
  height: number,
  format: number,
  type: number,
) {
  // PVRTC encodes at least two complete blocks per axis. Its footprint is
  // useful for sizing containers even on devices without the codec.
  switch (format) {
    case C.RGB_PVRTC_2BPPV1_Format:
    case C.RGBA_PVRTC_2BPPV1_Format:
      return (
        Math.max(2, Math.ceil(width / 8)) *
        Math.max(2, Math.ceil(height / 4)) *
        8
      );
    case C.RGB_PVRTC_4BPPV1_Format:
    case C.RGBA_PVRTC_4BPPV1_Format:
      return (
        Math.max(2, Math.ceil(width / 4)) *
        Math.max(2, Math.ceil(height / 4)) *
        8
      );
  }
  if (format >= C.RGB_S3TC_DXT1_Format) {
    const name = blockTextureFormat(format);
    if (name) return compressedLevelBytes(width, height, name);
  }
  return width * height * texelBytes(format, type);
}

/** Fit editable UV transforms and measure encoded image storage without a GPU. */
export class TextureUtils {
  /** Center the entire image, extending UVs beyond its shorter axis. */
  static contain<T extends Texture>(texture: T, aspect: number): T {
    return fit(texture, aspect, "contain");
  }
  /** Crop a centered image to cover a surface with the given width-to-height ratio. */
  static cover<T extends Texture>(texture: T, aspect: number): T {
    return fit(texture, aspect, "cover");
  }
  /** Restore unit repeat and zero offset. Rotation and manual matrices stay authored. */
  static fill<T extends Texture>(texture: T): T {
    return fit(texture, 1, "fill");
  }
  /** Tightly packed bytes for one face of one mip level, excluding row padding.
   * Measuring a compressed format does not imply decoder or device support. */
  static getByteLength(
    width: number,
    height: number,
    format = RGBAFormat,
    type = UnsignedByteType,
  ): number {
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1
    )
      throw new RangeError(
        "Texture dimensions must be positive safe integers.",
      );
    const bytes = levelBytes(width, height, format, type);
    if (!Number.isSafeInteger(bytes))
      throw new RangeError("Unsafe texture byte count.");
    return bytes;
  }
}
