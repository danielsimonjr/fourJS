import {
  createTiffTextureLoader,
  type TiffTextureOptions,
} from "@fourjs/assets";
import { DataTextureLoader } from "../../image-loaders.js";

/** Decode the first TIFF image into RGBA8. JPEG strips need an application decoder. */
export class TIFFLoader extends DataTextureLoader {
  decodeJpeg?: TiffTextureOptions["decodeJpeg"];
  override async parse(buffer: ArrayBuffer) {
    const asset = await createTiffTextureLoader({
      decodeJpeg: this.decodeJpeg,
      flipY: true,
    }).parse(buffer);
    const { width, height, data } = asset;
    asset.dispose();
    return { width, height, data, flipY: false, generateMipmaps: true };
  }
}
