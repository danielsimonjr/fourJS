import type { Rectangle2 } from "@fourjs/math";
import {
  DEFAULT_RASTER_MAXIMUM_BYTES,
  MAXIMUM_SURFACE_DIMENSION,
  renderTargetByteLength,
  textureChainBytes,
  textureSliceSize,
  textureTexelBytes,
  validateReadbackRegion,
  type RenderTarget,
  type TextureSlice,
  type TextureSource,
} from "@fourjs/render";
import { HalfFloatType } from "./constants.js";
import { checkRaster } from "./image-utils.js";
import { filters, wraps } from "../three-texture-sampling.js";
import {
  Data3DTexture,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  NearestFilter,
  RedFormat,
  RGFormat,
  RGBAFormat,
  UnsignedByteType,
  UVMapping,
} from "./texture.js";

/** Linear color attachment and sampler options for a layered destination. */
export interface LayerOptions {
  type?: number;
  format?: number;
  colorSpace?: string;
  depthBuffer?: boolean;
  stencilBuffer?: boolean;
  samples?: number;
  magFilter?: number;
  minFilter?: number;
  generateMipmaps?: boolean;
  wrapS?: number;
  wrapT?: number;
  wrapR?: number;
}

type View = Data3DTexture | DataArrayTexture;

function source(view: View): TextureSource {
  const { width, height, depth, data } = view.image;
  const dimension = view instanceof Data3DTexture ? "3d" : "array";
  const half = view.type === HalfFloatType;
  const format =
    view.format === RGBAFormat
      ? half
        ? "rgba16float"
        : "rgba8unorm"
      : view.format === RGFormat
        ? "rg8unorm"
        : view.format === RedFormat
          ? "r8unorm"
          : null;
  if (
    !format ||
    (half ? view.format !== RGBAFormat : view.type !== UnsignedByteType) ||
    (view.colorSpace && view.colorSpace !== LinearSRGBColorSpace) ||
    data !== null ||
    view.mapping !== UVMapping ||
    view.flipY
  )
    throw new RangeError(
      "Expected a linear R8, RG8, RGBA8 or RGBA16F GPU attachment.",
    );
  if (!Number.isSafeInteger(depth) || depth < 1)
    throw new RangeError("Invalid render target depth.");
  if (width > MAXIMUM_SURFACE_DIMENSION || height > MAXIMUM_SURFACE_DIMENSION)
    throw new RangeError("Invalid layered surface dimension.");
  const bytes = textureTexelBytes(format);
  checkRaster(width, height, bytes * depth);
  if (
    textureChainBytes(
      width,
      height,
      depth,
      dimension,
      view.generateMipmaps,
      bytes,
    ) > DEFAULT_RASTER_MAXIMUM_BYTES
  )
    throw new RangeError("Layered texture mip chain exceeds 64 MiB.");
  const filter = filters[view.magFilter - NearestFilter],
    minFilter = filters[view.minFilter - NearestFilter];
  const wrapS = wraps[view.wrapS - 1000],
    wrapT = wraps[view.wrapT - 1000],
    wrapR = wraps[view.wrapR - 1000];
  if (
    !wrapS ||
    !wrapT ||
    !wrapR ||
    (filter !== "linear" && filter !== "nearest") ||
    !minFilter ||
    (!view.generateMipmaps && minFilter.includes("-mipmap-"))
  )
    throw new RangeError("Invalid layered sampler settings.");
  return {
    width,
    height,
    depth,
    dimension,
    format,
    filter,
    minFilter,
    wrapS,
    wrapT,
    wrapR,
    colorSpace: "linear",
    mipmaps: view.generateMipmaps,
    // WebGL allocates the chain via generateMipmap on the empty texture.
    // Later GPU slice copies leave authored neighboring levels in place.
    mipmapsAutoUpdate: true,
  };
}

/** A GPU-resident volume. Rendering writes storage without creating a CPU image. */
export class VolumeColor extends Data3DTexture {
  readonly isRenderTargetTexture = true;
  protected override readSource() {
    return source(this);
  }
  override clone() {
    return new VolumeColor().copy(this);
  }
  override toJSON(): never {
    throw new Error("Render target textures contain runtime pixels.");
  }
}

/** A GPU-resident image array with independently addressable layers. */
export class ArrayColor extends DataArrayTexture {
  readonly isRenderTargetTexture = true;
  protected override readSource() {
    return source(this);
  }
  override clone() {
    return new ArrayColor().copy(this);
  }
  override toJSON(): never {
    throw new Error("Render target textures contain runtime pixels.");
  }
}

function staging(width: number, height: number, options: LayerOptions) {
  if (options.samples !== undefined && ![0, 1, 4].includes(options.samples))
    throw new RangeError("Expected 0, 1 or 4 samples.");
  const half = options.type === HalfFloatType;
  if (
    renderTargetByteLength(
      width,
      height,
      half ? "rgba16float" : "rgba8",
      options.depthBuffer ?? true,
      false,
      options.stencilBuffer ?? false,
      false,
      options.samples || 1,
    ) > DEFAULT_RASTER_MAXIMUM_BYTES
  )
    throw new RangeError("Layered draw surface exceeds 64 MiB.");
}

/** Validated storage and slice coordinates shared by both GPU backends. */
export class LayerColor<T extends View = View> {
  readonly #options: LayerOptions;
  constructor(
    readonly texture: T,
    options: LayerOptions,
  ) {
    if ("depthTexture" in options && options.depthTexture != null)
      throw new TypeError(
        "Layered targets cannot attach 2D or cube depth textures.",
      );
    this.#options = {
      stencilBuffer: options.stencilBuffer,
      type: options.type,
      samples: options.samples,
      depthBuffer: options.depthBuffer,
    };
    texture.type = options.type ?? UnsignedByteType;
    texture.format = options.format ?? RGBAFormat;
    texture.colorSpace = options.colorSpace ?? texture.colorSpace;
    texture.generateMipmaps = options.generateMipmaps ?? false;
    texture.mipmapsAutoUpdate = true;
    texture.minFilter =
      options.minFilter ??
      (texture.generateMipmaps ? LinearMipmapLinearFilter : LinearFilter);
    texture.magFilter = options.magFilter ?? LinearFilter;
    texture.wrapS = options.wrapS ?? texture.wrapS;
    texture.wrapT = options.wrapT ?? texture.wrapT;
    texture.wrapR = options.wrapR ?? texture.wrapR;
    texture.validate();
    staging(texture.width, texture.height, options);
  }

  resize(surface: RenderTarget, width: number, height: number, depth: number) {
    const texture = this.texture;
    if (surface.disposed || texture.disposed)
      throw new Error("Disposed layered render target.");
    if (
      width === texture.width &&
      height === texture.height &&
      depth === texture.depth
    )
      return;
    const previous = texture.image;
    texture.image = { width, height, depth, data: null };
    try {
      texture.validate();
      staging(width, height, this.#options);
      texture.needsUpdate = true;
      surface.resize(width, height);
    } catch (error) {
      texture.image = previous;
      throw error;
    }
  }

  address(layer: number, mipLevel: number): TextureSlice {
    const texture = this.texture.native;
    if (
      (this.#options.type === HalfFloatType) !==
      (texture.format === "rgba16float")
    )
      throw new RangeError(
        "Cannot change a layered render target component type.",
      );
    staging(texture.width, texture.height, this.#options);
    const slice = { texture, layer, mipLevel };
    textureSliceSize(slice);
    return slice;
  }

  /** Validate dimensions, layer limits and padded transfer sizes before a GPU allocation. */
  checked(
    layer: number,
    mipLevel: number,
    limits: { edge: number; layers: number; float: boolean },
    region?: Rectangle2,
  ) {
    const slice = this.address(layer, mipLevel),
      texture = slice.texture;
    if (
      texture.width > limits.edge ||
      texture.height > limits.edge ||
      texture.depth > limits.layers
    )
      throw new RangeError("Layered target exceeds the device texture limits.");
    const half = texture.format === "rgba16float";
    if (half && !limits.float)
      throw new RangeError("Half-float render targets are unavailable.");
    if (region) {
      const { width, height } = textureSliceSize(slice);
      validateReadbackRegion(region, width, height);
      const stride =
        Math.ceil((region.width * textureTexelBytes(texture.format)) / 256) *
        256;
      if (stride * region.height > DEFAULT_RASTER_MAXIMUM_BYTES)
        throw new RangeError("Layer readback exceeds 64 MiB.");
      checkRaster(region.width, region.height, half ? 16 : 4);
    }
    return slice;
  }
}
