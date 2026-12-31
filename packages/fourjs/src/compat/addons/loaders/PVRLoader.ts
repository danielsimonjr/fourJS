import { parsePvr } from "@fourjs/assets";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "@fourjs/render";
import {
  CompressedTextureLoader,
  type DecodedBlocks,
} from "../../compressed-loader.js";
import {
  RGBA_PVRTC_2BPPV1_Format,
  RGBA_PVRTC_4BPPV1_Format,
  RGB_PVRTC_2BPPV1_Format,
  RGB_PVRTC_4BPPV1_Format,
} from "../../constants.js";
import { SRGBColorSpace, type BlockMip } from "../../texture.js";

/** Read PVRTC1 RGB and RGBA textures from PVR v2/v3 containers, including cubemaps and mip chains. */
export class PVRLoader extends CompressedTextureLoader {
  override parse(buffer: ArrayBuffer, loadMipmaps = true): DecodedBlocks {
    const asset = parsePvr(buffer, {
      maximumBytes: DEFAULT_RASTER_MAXIMUM_BYTES,
    });
    const format =
      asset.bitsPerPixel === 2
        ? asset.alpha
          ? RGBA_PVRTC_2BPPV1_Format
          : RGB_PVRTC_2BPPV1_Format
        : asset.alpha
          ? RGBA_PVRTC_4BPPV1_Format
          : RGB_PVRTC_4BPPV1_Format;
    const isCubemap = asset.faces.length === 6;
    const mipmapCount = loadMipmaps ? asset.faces[0].length : 1;
    const mipmaps: BlockMip[] = [];
    for (const face of asset.faces) {
      for (let i = 0; i < mipmapCount; i++) {
        const mip = face[i];
        mipmaps.push({
          width: mip.width,
          height: mip.height,
          data: mip.data,
        });
      }
    }
    return {
      width: asset.width,
      height: asset.height,
      format,
      mipmaps,
      mipmapCount,
      isCubemap,
      colorSpace: asset.colorSpace === "srgb" ? SRGBColorSpace : "",
    };
  }
}
