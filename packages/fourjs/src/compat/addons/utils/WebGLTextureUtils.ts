import { resizeRgba8 } from "../../../resize-rgba8.js";
import { DataTexture, RGBAFormat, type Texture } from "../../texture.js";

interface ReadableTextureImage {
  readonly width?: number;
  readonly height?: number;
  readonly data?: ArrayLike<number>;
}

/**
 * Produces an uncompressed RGBA8 {@link DataTexture} from a texture, optionally
 * downscaling to fit within `maxTextureSize` via native {@link resizeRgba8}.
 */
export function decompress(
  texture: Texture,
  maxTextureSize = Infinity,
  _renderer?: unknown,
): DataTexture {
  const image = (texture.image ?? {}) as ReadableTextureImage;
  const nativeData = texture.native.data;
  const srcWidth = Math.max(1, Math.floor(image.width ?? texture.native.width));
  const srcHeight = Math.max(
    1,
    Math.floor(image.height ?? texture.native.height),
  );

  let rgba: Uint8Array;
  let flipY = texture.flipY;
  const texels = srcWidth * srcHeight;
  const channels =
    nativeData instanceof Uint8Array ? nativeData.length / texels : 0;
  if (
    nativeData instanceof Uint8Array &&
    (channels === 1 || channels === 2 || channels >= 4)
  ) {
    // The native rows already have the flip of the source applied.
    flipY = false;
    if (channels >= 4) rgba = nativeData.slice(0, texels * 4);
    else {
      // Red and red-green textures read as zero in the missing channels.
      rgba = new Uint8Array(texels * 4);
      for (let i = 0; i < texels; i++) {
        rgba[i * 4] = nativeData[i * channels];
        if (channels === 2) rgba[i * 4 + 1] = nativeData[i * 2 + 1];
        rgba[i * 4 + 3] = 255;
      }
    }
  } else if (image.data && image.data.length >= srcWidth * srcHeight * 4) {
    rgba = new Uint8Array(srcWidth * srcHeight * 4);
    for (let i = 0; i < rgba.length; i++) {
      rgba[i] = image.data[i];
    }
  } else {
    rgba = new Uint8Array(srcWidth * srcHeight * 4);
  }

  let width = srcWidth;
  let height = srcHeight;
  if (Number.isFinite(maxTextureSize) && maxTextureSize > 0) {
    const limit = Math.max(1, Math.floor(maxTextureSize));
    if (width > limit || height > limit) {
      const scale = Math.min(limit / width, limit / height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
      rgba = resizeRgba8(rgba, srcWidth, srcHeight, width, height);
    }
  }

  const out = new DataTexture(rgba, width, height, RGBAFormat);
  out.colorSpace = texture.colorSpace;
  out.wrapS = texture.wrapS;
  out.wrapT = texture.wrapT;
  out.minFilter = texture.minFilter;
  out.magFilter = texture.magFilter;
  out.flipY = flipY;
  out.needsUpdate = true;
  return out;
}
