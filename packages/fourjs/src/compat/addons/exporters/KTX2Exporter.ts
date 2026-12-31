import { exportKtx2 } from "@fourjs/assets";
import type { DataTexture, Data3DTexture } from "../../texture.js";
import type { Target } from "../../render-target.js";
import { texturePixels, type TextureReader } from "./texture-read.js";

/** Write uncompressed KTX2 texels and row orientation for a texture or 2D draw target. */
export class KTX2Exporter {
  parse(texture: DataTexture | Data3DTexture): Promise<Uint8Array>;
  parse(renderer: TextureReader, target: Target): Promise<Uint8Array>;
  async parse(
    input: DataTexture | Data3DTexture | TextureReader,
    target?: Target,
  ) {
    return exportKtx2(await texturePixels(input, target));
  }
}
