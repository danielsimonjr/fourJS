import { FourError } from "@fourjs/core";
import { integerSampleType } from "@fourjs/materials";
import { ExternalTexture, type ComputeTextureBinding } from "@fourjs/render";
import {
  createTextureBindGroupLayout,
  MAP_TEXTURE_BINDING,
  MAP_SAMPLER_BINDING,
} from "./wgpu-bindings.js";
import {
  GPU_TEXTURE_USAGE,
  type GpuDevice,
  type GpuTexture,
  type GpuTextureView,
} from "./webgpu-device.js";

/** WebGPU storage formats supported by the material and compute bindings. */
export type StorageTextureFormat =
  "rgba8unorm" | "rgba8uint" | "rgba8sint" | "r32uint";

/** Dimensions, storage representation and optional debug name of a device-local image. */
export interface StorageTextureOptions {
  /** Number of texels along x. */
  readonly width: number;
  /** Number of texels along y. */
  readonly height: number;
  /** Omit for a 2D image. Supplying a depth, including one, creates a 3D volume. */
  readonly depth?: number;
  /** Fixed layer count for a 2D array. Mutually exclusive with volume depth. */
  readonly layers?: number;
  /** Number of writable mip levels, including level zero. Defaults to one. */
  readonly mipLevelCount?: number;
  /** WGSL storage texel format. Defaults to normalized RGBA8. */
  readonly format?: StorageTextureFormat;
  /** Optional WebGPU allocation label. */
  readonly label?: string;
}

/** GPU-resident image shared by compute bindings and material texture slots on its creating device. */
export class WgpuStorageTexture extends ExternalTexture {
  readonly isStorageTexture = true;
  readonly dimension: "2d" | "3d" | "array";
  readonly depth: number;
  readonly format: StorageTextureFormat;
  #texture: GpuTexture | null;
  #device: GpuDevice | null;
  #released: ((texture: WgpuStorageTexture) => void) | null;
  /** Number of allocated mip levels. */
  readonly mipLevelCount: number;
  readonly #views = new Map<number, GpuTextureView>();
  constructor(
    device: GpuDevice,
    options: StorageTextureOptions,
    private readonly readable: boolean,
    released: (texture: WgpuStorageTexture) => void,
  ) {
    const { width, height, layers, format = "rgba8unorm" } = options;
    const array = layers !== undefined;
    if (array && options.depth !== undefined)
      throw new RangeError(
        "Specify storage texture layers or volume depth, not both.",
      );
    const dimension = options.depth === undefined ? "2d" : "3d";
    const viewDimension = array ? "2d-array" : dimension;
    const depth = array ? layers : (options.depth ?? 1);
    if (
      array &&
      (!Number.isSafeInteger(layers) ||
        layers < 1 ||
        layers > (device.limits?.maxTextureArrayLayers ?? 256))
    )
      throw new RangeError(
        "Storage texture layers exceed the supported range.",
      );
    const maximum =
      device.limits?.[
        dimension === "2d" ? "maxTextureDimension2D" : "maxTextureDimension3D"
      ] ?? (dimension === "2d" ? 8192 : 2048);
    if (
      !(array ? [width, height] : [width, height, depth]).every(
        (n) => Number.isSafeInteger(n) && n > 0 && n <= maximum,
      )
    )
      throw new RangeError(
        `Storage texture dimensions must be integers from 1 to ${maximum}.`,
      );
    if (!["rgba8unorm", "rgba8uint", "rgba8sint", "r32uint"].includes(format))
      throw new RangeError(`Unsupported storage texture format: ${format}`);
    const levels = options.mipLevelCount ?? 1;
    const maxLevels =
      1 + Math.floor(Math.log2(Math.max(width, height, array ? 1 : depth)));
    if (!Number.isInteger(levels) || levels < 1 || levels > maxLevels)
      throw new RangeError(
        `Storage texture mip count must be from 1 to ${maxLevels}.`,
      );
    let byteLength = 0;
    for (let level = 0; level < levels; level++)
      byteLength +=
        Math.max(1, width >> level) *
        Math.max(1, height >> level) *
        (array ? depth : Math.max(1, depth >> level)) *
        4;
    const texture = device.createTexture({
      mipLevelCount: levels,
      label: options.label,
      dimension,
      size: [width, height, depth],
      format,
      usage:
        GPU_TEXTURE_USAGE.STORAGE_BINDING |
        GPU_TEXTURE_USAGE.TEXTURE_BINDING |
        GPU_TEXTURE_USAGE.COPY_SRC,
    });
    let record;
    try {
      const view = texture.createView({ dimension: viewDimension });
      const sampleType = integerSampleType(format) ?? "float";
      const filter = sampleType === "float" ? "linear" : "nearest";
      const sampler = device.createSampler({
        addressModeU: "clamp-to-edge",
        addressModeV: "clamp-to-edge",
        magFilter: filter,
        minFilter: filter,
        mipmapFilter: "nearest",
      });
      const layout = createTextureBindGroupLayout(
        device,
        viewDimension,
        sampleType,
      );
      const bindGroup = device.createBindGroup({
        layout,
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
        dimension: array ? "array" : dimension,
        depth,
        levels,
        byteLength,
      };
    } catch (error) {
      texture.destroy?.();
      throw error;
    }
    super(width, height, device, record);
    this.dimension = array ? "array" : dimension;
    this.depth = depth;
    this.format = format;
    this.#texture = texture;
    this.#device = device;
    this.#released = released;
    this.mipLevelCount = levels;
    if (levels === 1) this.#views.set(0, record.view);
  }
  /** Validates an allocated mip level for dispatch or readback. */
  assertMipLevel(level: number): void {
    if (!Number.isInteger(level) || level < 0 || level >= this.mipLevelCount)
      throw new RangeError("Storage texture mip level is out of range.");
  }
  /** Rejects use of a released image or one from a different device. */
  allocation(device: GpuDevice): GpuTexture {
    if (device !== this.#device || !this.#texture)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Storage texture must be live and belong to this device.",
      );
    return this.#texture;
  }
  /** Checks a storage binding against the device and supported WGSL access modes. */
  storageView(
    device: GpuDevice,
    access: NonNullable<ComputeTextureBinding["access"]>,
    level: number,
  ): GpuTextureView {
    const texture = this.allocation(device);
    if (!["read-only", "write-only", "read-write"].includes(access))
      throw new RangeError(`Unknown storage texture access: ${access}`);
    if (access !== "write-only" && !this.readable)
      throw new FourError(
        "UNSUPPORTED_GPU_FEATURE",
        "Reading a storage image requires the WGSL readonly_and_readwrite_storage_textures feature.",
      );
    if (
      access === "read-write" &&
      this.format !== "r32uint" &&
      !device.features?.has("texture-formats-tier2")
    )
      throw new FourError(
        "UNSUPPORTED_GPU_FEATURE",
        "Read-write RGBA storage images require texture-formats-tier2.",
      );
    this.assertMipLevel(level);
    let view = this.#views.get(level);
    if (!view) {
      view = texture.createView({
        dimension: this.dimension === "array" ? "2d-array" : this.dimension,
        baseMipLevel: level,
        mipLevelCount: 1,
      });
      this.#views.set(level, view);
    }
    return view;
  }
  /** Releases the allocation once. Renderer disposal or device loss releases remaining images. */
  override dispose(): void {
    if (!this.#texture) return;
    super.dispose();
    this.#views.clear();
    this.#texture.destroy?.();
    this.#texture = this.#device = null;
    this.#released?.(this);
    this.#released = null;
  }
}
