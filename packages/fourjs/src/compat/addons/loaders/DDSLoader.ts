import { createDdsBlockLoader } from "@fourjs/assets";
import {
  CompressedTextureLoader,
  decodedBlocks,
} from "../../compressed-loader.js";

/** Read compressed DDS files and preserve their authored GPU levels. */
export class DDSLoader extends CompressedTextureLoader {
  override parse(buffer: ArrayBuffer, loadMipmaps = true) {
    return decodedBlocks(
      createDdsBlockLoader({ mipmaps: loadMipmaps }).parse(buffer),
    );
  }
}
