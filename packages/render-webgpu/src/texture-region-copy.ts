import {
  resolveTextureRegionCopy,
  type Texture,
  type TextureRegionCopy,
} from "@fourjs/render";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Copies a texel region between explicit native texture mips in a single GPU command. */
export function copyWebgpuTextureRegion(
  renderer: WebgpuRenderer,
  source: Texture,
  destination: Texture,
  region?: TextureRegionCopy,
): void {
  const copy = resolveTextureRegionCopy(source, destination, region);
  const [device, , textures] = renderer[webgpuTargetResources]();
  if (!device || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture copy device is required.");
  const src = textures.acquireResource(source),
    dst = textures.acquireResource(destination);
  if (!src || !dst)
    throw new Error("Unable to acquire texture copy resources.");
  const encoder = device.createCommandEncoder();
  if (!encoder.copyTextureToTexture)
    throw new Error("WebGPU texture copies are unavailable.");
  encoder.copyTextureToTexture(
    {
      texture: src.texture,
      origin: copy.sourceOrigin,
      mipLevel: copy.sourceMip,
    },
    {
      texture: dst.texture,
      origin: copy.destinationOrigin,
      mipLevel: copy.destinationMip,
    },
    copy.extent,
  );
  device.queue.submit([encoder.finish()]);
}
