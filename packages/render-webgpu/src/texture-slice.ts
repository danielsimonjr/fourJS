import {
  textureSliceSize,
  validateTextureSliceCopy,
  type Renderer,
  type RenderTarget,
  type TextureSlice,
  type TextureSliceTarget,
} from "@fourjs/render";
import { targetResources } from "./target-resources.js";
import { readTexturePixels } from "./wgpu-readback.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Copies a rendered frame into a native array or volume subresource, preserving the engine's bottom-row-first sampled texture convention. */
export function copyWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  source: RenderTarget,
  slice: TextureSlice,
): void {
  validateTextureSliceCopy(source, slice);
  const { device, targets, textures } = renderer[targetResources]();
  if (!device || !targets || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture copy device is required.");
  const src = targets.acquire(source),
    dst = textures.acquire(slice.texture);
  if (!src || !dst)
    throw new Error("Unable to acquire texture slice resources.");
  const encoder = device.createCommandEncoder();
  if (!encoder.copyTextureToTexture)
    throw new Error("WebGPU texture copies are unavailable.");
  // Framebuffers store their physical top row first. Authored array and volume
  // textures store v=0 first. Copies retain binary16 and encoded sRGB bits.
  for (let y = 0; y < source.height; y++)
    encoder.copyTextureToTexture(
      { texture: src.colorTexture, origin: [0, source.height - 1 - y, 0] },
      {
        texture: dst.texture,
        mipLevel: slice.mipLevel ?? 0,
        origin: [0, y, slice.layer],
      },
      [source.width, 1, 1],
    );
  device.queue.submit([encoder.finish()]);
}

/** Renders a normal scene and commits it to the selected array layer or volume slice. */
export function renderWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  root: Parameters<Renderer["render"]>[0],
  views: Parameters<Renderer["render"]>[1],
  target: TextureSliceTarget,
  interpolation?: Parameters<Renderer["render"]>[2],
): void {
  validateTextureSliceCopy(target.surface, target.slice);
  if (!views.length) return;
  renderer.render(root, views, interpolation, target.surface);
  copyWebgpuTextureSlice(renderer, target.surface, target.slice);
}

/** Reads one texture subresource as native bottom-row-first RGBA bytes or floating-point values. */
export async function readWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  slice: TextureSlice,
): Promise<ArrayBuffer> {
  const { width, height } = textureSliceSize(slice),
    { device, textures } = renderer[targetResources]();
  if (!device || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture readback device is required.");
  const record = textures.acquire(slice.texture);
  if (!record) throw new Error("Unable to acquire slice texture.");
  const pixels = await readTexturePixels(
    device,
    record.texture,
    width,
    height,
    undefined,
    slice.texture.format === "rgba16float",
    { layer: slice.layer, mipLevel: slice.mipLevel ?? 0 },
  );
  if (!pixels) throw new Error("WebGPU texture readback is unavailable.");
  return pixels;
}
