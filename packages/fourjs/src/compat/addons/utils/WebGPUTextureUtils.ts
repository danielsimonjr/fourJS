import type { DataTexture, Texture } from "../../texture.js";
import { decompress as decompressSync } from "./WebGLTextureUtils.js";

/**
 * Asynchronously produces an uncompressed RGBA8 {@link DataTexture} for WebGPU
 * workflows, optionally downscaling to fit within `maxTextureSize`.
 */
export async function decompress(
  texture: Texture,
  maxTextureSize = Infinity,
  renderer?: unknown,
): Promise<DataTexture> {
  // An async function turns a validation error into a rejection.
  return decompressSync(texture, maxTextureSize, renderer);
}
