import {
  resolveFramebufferCopy,
  type FramebufferCopyRegion,
  type RenderTarget,
  type Texture,
} from "@fourjs/render";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Copy resolved framebuffer rows into the bottom-left origin of an authored 2D texture mip. */
export function copyWebgpuFramebufferToTexture(
  renderer: WebgpuRenderer,
  source: RenderTarget,
  destination: Texture,
  options: FramebufferCopyRegion = {},
): void {
  const { x, y, width, height, mipLevel } = resolveFramebufferCopy(
    destination,
    options,
    source,
  );
  const [device, targets, textures] = renderer[webgpuTargetResources]();
  if (!device || !targets || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU framebuffer copy device is required.");
  const src = targets.acquire(source),
    dst = textures.acquireResource(destination);
  if (!src || !dst)
    throw new Error("Unable to acquire framebuffer copy resources.");
  const encoder = device.createCommandEncoder();
  if (!encoder.copyTextureToTexture)
    throw new Error("WebGPU texture copies are unavailable.");
  // A framebuffer's first physical row is its top. Authored texture data starts at v=0.
  for (let row = 0; row < height; row++) {
    encoder.copyTextureToTexture(
      { texture: src.colorTexture, origin: [x, src.height - 1 - y - row, 0] },
      { texture: dst.texture, mipLevel, origin: [0, row, 0] },
      [width, 1, 1],
    );
  }
  device.queue.submit([encoder.finish()]);
}
