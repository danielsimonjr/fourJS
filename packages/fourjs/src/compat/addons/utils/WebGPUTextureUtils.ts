import type { DataTexture, Texture } from "../../texture.js";
import { decompress as decompressSync } from "./WebGLTextureUtils.js";

/**
 * Asynchronously produces an uncompressed RGBA8 {@link DataTexture} for WebGPU
 * workflows, optionally downscaling to fit within `maxTextureSize`.
 */
export function decompress(
  texture: Texture,
  maxTextureSize = Infinity,
  renderer?: unknown,
): Promise<DataTexture> {
  // A validation error inside the callback rejects the promise.
  return Promise.resolve().then(() =>
    decompressSync(texture, maxTextureSize, renderer),
  );
}
