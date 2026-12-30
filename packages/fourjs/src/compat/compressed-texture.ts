import { textureBlockLayouts } from "@fourjs/core";
import {
  compressedLevelBytes,
  DEFAULT_RASTER_MAXIMUM_BYTES,
  type TextureSource,
} from "@fourjs/render";
import { sampledSource } from "../three-texture.js";
import { wraps } from "../three-texture-sampling.js";
import { blockTextureFormat } from "./texture-utils.js";
import {
  Texture,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
  UVMapping,
  CubeReflectionMapping,
  CubeRefractionMapping,
  NoColorSpace,
  type BlockFace,
  type BlockMip,
  type LayerImage,
  type TextureMeta,
} from "./texture.js";

/** Authored compressed mip levels. Data remains in the device's block format. */
export class CompressedTexture extends Texture {
  readonly isCompressedTexture = true;
  mipmaps: BlockMip[];
  constructor(
    mipmaps: readonly BlockMip[] = [],
    width = 1,
    height = 1,
    format = RGBAFormat,
    type = UnsignedByteType,
    mapping = UVMapping,
    wrapS = ClampToEdgeWrapping,
    wrapT = ClampToEdgeWrapping,
    magFilter = LinearFilter,
    minFilter = LinearMipmapLinearFilter,
    anisotropy = 1,
    colorSpace = NoColorSpace,
  ) {
    super(
      { width, height, data: null },
      mapping,
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      anisotropy,
      colorSpace,
    );
    this.mipmaps = mipmaps.slice();
    this.generateMipmaps = false;
    this.flipY = false;
  }
  override copy(source: Texture) {
    if (
      !(source instanceof CompressedTexture) ||
      source.constructor !== this.constructor
    )
      throw new TypeError("Expected matching compressed texture dimensions.");
    this.mipmaps = source.mipmaps.slice();
    return super.copy(source);
  }
  override clone() {
    return new CompressedTexture().copy(this);
  }
  get isCubeTexture(): boolean {
    return Array.isArray(this.image);
  }
  override get nativeCube(): Texture["nativeCube"] {
    return this.isCubeTexture && !this.disposed ? this.native : null;
  }
  protected override readSource(): TextureSource {
    const format = blockTextureFormat(this.format);
    if (!format || this.type !== UnsignedByteType)
      throw new RangeError("Expected a supported compressed byte format.");
    if (this.flipY || this.generateMipmaps || this.premultiplyAlpha)
      throw new RangeError(
        "Compressed textures require preprocessed blocks and authored mipmaps.",
      );
    const cube = this.isCubeTexture;
    const array = this instanceof CompressedArrayTexture;
    if (
      cube
        ? this.mapping !== CubeReflectionMapping &&
          this.mapping !== CubeRefractionMapping
        : this.mapping !== UVMapping
    )
      throw new RangeError("Invalid compressed texture mapping.");
    const { width, height } = this;
    const layers = cube ? 6 : array ? this.depth : 1;
    const layout = textureBlockLayouts[format]!;
    if (
      ![width, height, layers].every((n) => Number.isSafeInteger(n) && n > 0) ||
      width % layout[2] ||
      height % (layout[7] ?? layout[2]) ||
      (cube && width !== height)
    )
      throw new RangeError(
        "Invalid compressed texture dimensions or block alignment.",
      );
    const faces = cube ? (this.image as BlockFace[]) : undefined;
    if (
      faces &&
      (faces.length !== 6 ||
        faces.some((f) => f.width !== width || f.height !== height))
    )
      throw new RangeError("Expected six matching compressed cube faces.");
    const chains = faces ? faces.map((f) => f.mipmaps) : [this.mipmaps];
    const count = chains[0]?.length;
    if (
      !count ||
      count > Math.floor(Math.log2(Math.max(width, height))) + 1 ||
      chains.some((chain) => chain.length !== count)
    )
      throw new RangeError("Expected matching compressed mip levels.");
    // Validate every face and byte count before packing even the first level.
    let total = 0;
    for (let i = 0; i < count; i++) {
      const w = Math.max(1, Math.floor(width / 2 ** i)),
        h = Math.max(1, Math.floor(height / 2 ** i));
      const bytes = compressedLevelBytes(w, h, format) * (array ? layers : 1);
      total += bytes * chains.length;
      if (total > DEFAULT_RASTER_MAXIMUM_BYTES)
        throw new RangeError("Compressed blocks exceed 64 MiB.");
      for (const chain of chains) {
        const entry = chain[i];
        if (
          entry?.width !== w ||
          entry.height !== h ||
          !(entry.data instanceof Uint8Array) ||
          entry.data.byteLength !== bytes
        )
          throw new RangeError(`Malformed compressed mip level ${i}.`);
      }
    }
    const levels = chains[0].map(({ data }, i) => {
      if (!cube) return data;
      const packed = new Uint8Array(data.byteLength * 6);
      chains.forEach((chain, face) =>
        packed.set(chain[i].data, face * data.byteLength),
      );
      return packed;
    });
    const wrapR = array ? wraps[this.wrapR - 1000] : undefined;
    if (array && !wrapR)
      throw new RangeError("Invalid compressed array wrap mode.");
    return sampledSource(
      {
        width,
        height,
        format,
        levels,
        dimension: cube ? "cube" : array ? "array" : "2d",
        ...(array ? { depth: layers, wrapR } : {}),
      },
      this.textureSettings(),
    );
  }
  override toJSON(_meta?: TextureMeta | string): Record<string, unknown> {
    throw new TypeError(
      "Keep the compressed source file. Object JSON cannot store block mip levels.",
    );
  }
}

/** A mip chain with a fixed layer count and sparse uploads across every level. */
export class CompressedArrayTexture extends CompressedTexture {
  readonly isCompressedArrayTexture = true;
  readonly layerUpdates = new Set<number>();
  wrapR = ClampToEdgeWrapping;
  constructor(
    mipmaps: readonly BlockMip[] = [],
    width = 1,
    height = 1,
    depth = 1,
    format = RGBAFormat,
    type = UnsignedByteType,
  ) {
    super(mipmaps, width, height, format, type);
    const image: LayerImage = { width, height, depth, data: null };
    this.image = image;
  }
  override get depth() {
    return (this.image as LayerImage).depth;
  }
  protected override updatedLayers() {
    return this.layerUpdates;
  }
  addLayerUpdate(layer: number) {
    this.checkLayer(layer);
    this.layerUpdates.add(layer);
  }
  clearLayerUpdates() {
    this.layerUpdates.clear();
  }
  override copy(source: Texture) {
    if (!(source instanceof CompressedArrayTexture))
      throw new TypeError("Expected a compressed array.");
    this.clearLayerUpdates();
    this.wrapR = source.wrapR;
    return super.copy(source);
  }
  override clone() {
    return new CompressedArrayTexture().copy(this);
  }
}

/** Six matching compressed images ordered positive then negative for X, Y and Z. */
export class CompressedCubeTexture extends CompressedTexture {
  readonly isCompressedCubeTexture = true;
  constructor(
    images: BlockFace[] = [],
    format = RGBAFormat,
    type = UnsignedByteType,
  ) {
    super([], 1, 1, format, type, CubeReflectionMapping);
    this.images = images;
  }
  get images() {
    return this.image as BlockFace[];
  }
  set images(value: BlockFace[]) {
    this.image = value;
  }
  override clone() {
    return new CompressedCubeTexture().copy(this);
  }
}
