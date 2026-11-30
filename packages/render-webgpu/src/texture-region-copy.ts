import {
  resolveTextureRegionCopy,
  type Texture,
  type RenderTarget,
  type TextureRegionCopy,
} from "@fourjs/render";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Copies a texel region to an authored texture mip or single-sample render target in one GPU submission. */
export function copyWebgpuTextureRegion(
  renderer: WebgpuRenderer,
  source: Texture,
  destination: Texture | RenderTarget,
  region?: TextureRegionCopy,
): void {
  const copy = resolveTextureRegionCopy(source, destination, region);
  const [device, targets, textures] = renderer[webgpuTargetResources]();
  if (!device || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture copy device is required.");
  const src = textures.acquireResource(source),
    dst =
      "colorTexture" in destination
        ? targets?.acquire(destination)?.colorTexture
        : textures.acquireResource(destination)?.texture;
  if (!src || !dst)
    throw new Error("Unable to acquire texture copy resources.");
  const encoder = device.createCommandEncoder();
  if (!encoder.copyTextureToTexture)
    throw new Error("WebGPU texture copies are unavailable.");
  if ("colorTexture" in destination) {
    const [sx, sy, sz] = copy.sourceOrigin,
      [dx, dy] = copy.destinationOrigin,
      [width, height] = copy.extent;
    // Authored textures store v=0 first; framebuffer memory starts at its top row.
    for (let row = 0; row < height; row++)
      encoder.copyTextureToTexture(
        {
          texture: src.texture,
          origin: [sx, sy + row, sz],
          mipLevel: copy.sourceMip,
        },
        { texture: dst, origin: [dx, destination.height - 1 - dy - row, 0] },
        [width, 1, 1],
      );
  } else {
    encoder.copyTextureToTexture(
      {
        texture: src.texture,
        origin: copy.sourceOrigin,
        mipLevel: copy.sourceMip,
      },
      {
        texture: dst,
        origin: copy.destinationOrigin,
        mipLevel: copy.destinationMip,
      },
      copy.extent,
    );
  }
  device.queue.submit([encoder.finish()]);
}
