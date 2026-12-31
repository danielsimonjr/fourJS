import { createTgaTextureLoader } from "@fourjs/assets";
import { DataTextureLoader } from "../../image-loaders.js";

/** Decode raw or run-length Targa texels in native bottom-first byte order. */
export class TGALoader extends DataTextureLoader {
  override async parse(buffer: ArrayBuffer) {
    const asset = await createTgaTextureLoader().parse(buffer);
    const { width, height, data } = asset;
    asset.dispose();
    return { width, height, data, flipY: false, generateMipmaps: true };
  }
}
