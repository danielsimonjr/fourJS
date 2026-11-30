import { ExternalTexture } from "@fourjs/render";
import type { GpuDevice, GpuTexture } from "./webgpu-device.js";
import {
  createTextureBindGroupLayout,
  MAP_TEXTURE_BINDING,
  MAP_SAMPLER_BINDING,
} from "./wgpu-bindings.js";

interface BorrowedGpuTexture extends GpuTexture {
  readonly width: number;
  readonly height: number;
  readonly mipLevelCount: number;
  readonly dimension: string;
  readonly depthOrArrayLayers: number;
}

/** Borrows a filterable 2D color texture, checking ownership and sampling compatibility on the device. */
export async function importWebgpuTexture(
  owner: GpuDevice | { pushErrorScope(type: "validation"): void },
  handle: GpuTexture,
  filter: "nearest" | "linear" = "linear",
): Promise<ExternalTexture> {
  const device = owner as GpuDevice;
  const texture = handle as BorrowedGpuTexture;
  const validation = device as GpuDevice & {
    pushErrorScope(type: "validation"): void;
    popErrorScope(): Promise<{ message: string } | null>;
  };
  if (texture.dimension !== "2d" || texture.depthOrArrayLayers !== 1)
    throw new TypeError("Expected a single-layer WebGPU 2D texture.");
  validation.pushErrorScope("validation");
  let record;
  try {
    const view = texture.createView();
    const sampler = device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: filter,
      minFilter: filter,
      mipmapFilter: filter,
    });
    const bindGroup = device.createBindGroup({
      layout: createTextureBindGroupLayout(device),
      entries: [
        { binding: MAP_TEXTURE_BINDING, resource: view },
        { binding: MAP_SAMPLER_BINDING, resource: sampler },
      ],
    });
    record = {
      texture,
      view,
      sampler,
      bindGroup,
      version: 0,
      dimension: "2d",
      depth: 1,
      levels: texture.mipLevelCount,
      byteLength: 0,
    };
  } catch (error) {
    await validation.popErrorScope();
    throw error;
  }
  const error = await validation.popErrorScope();
  if (error) throw new TypeError(error.message);
  return new ExternalTexture(texture.width, texture.height, device, record);
}
