import { createKtx1BlockLoader } from "@fourjs/assets";
import {
  CompressedTextureLoader,
  decodedBlocks,
} from "../../compressed-loader.js";

/** Read compressed KTX 1 files and preserve their authored GPU levels. */
export class KTXLoader extends CompressedTextureLoader {
  override parse(buffer: ArrayBuffer, loadMipmaps = true) {
    return decodedBlocks(
      createKtx1BlockLoader({ mipmaps: loadMipmaps }).parse(buffer),
    );
  }
}
