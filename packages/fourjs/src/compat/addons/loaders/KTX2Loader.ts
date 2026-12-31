import {
  binaryLoader,
  createBoundedBasisTranscoder,
  createKtx2BlockLoader,
  createKtx2ImageLoader,
  DEFAULT_MAXIMUM_BYTES,
  parseKtx2,
  type AssetLoadOptions,
  type AssetManager,
  type BasisTranscoder,
  type Ktx2BlockAsset,
} from "@fourjs/assets";
import {
  registerExtendedTextureFormats,
  textureBlockLayouts,
  type TextureBlockFormat,
} from "@fourjs/core";
import {
  CompressedArrayTexture,
  CompressedCubeTexture,
  CompressedTexture,
} from "../../compressed-texture.js";
import { FloatType, HalfFloatType } from "../../constants.js";
import {
  Data3DTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  NoColorSpace,
  RedFormat,
  RGFormat,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type BlockFace,
  type BlockMip,
} from "../../texture.js";
import { ModelLoader } from "./geometry-loader.js";

/** Loaded texture type returned by {@link KTX2Loader}. */
export type KTX2Texture = CompressedTexture | DataTexture | Data3DTexture;

/** Optional Basis/Zstd/budget settings for {@link KTX2Loader}. */
export interface Ktx2TranscoderConfig {
  basisTranscoder?: BasisTranscoder | null;
  wasmBinary?: Uint8Array;
  decompressZstd?: (
    source: Uint8Array,
    expected: number,
  ) => Uint8Array | Promise<Uint8Array>;
  maximumBytes?: number;
  maximumWorkingBytes?: number;
  basisOrientation?: "trust";
}

interface RendererLike {
  init?(): Promise<unknown>;
  native?: {
    capabilities?: {
      compressedTextureFormats?: readonly string[];
    };
  };
  extensions?: {
    has?(name: string): boolean;
  };
  hasFeature?(name: string): boolean;
}

function collectSupportedFormats(renderer: RendererLike): string[] {
  const formats = new Set<string>();
  const nativeFormats = renderer.native?.capabilities?.compressedTextureFormats;
  if (nativeFormats) {
    for (const f of nativeFormats) formats.add(f);
  }
  const hasExt = (name: string) =>
    renderer.extensions?.has?.(name) ?? renderer.hasFeature?.(name) ?? false;
  if (
    hasExt("EXT_texture_compression_bptc") ||
    hasExt("texture-compression-bc")
  ) {
    formats.add("bc7-rgba-unorm");
    formats.add("bc6h-rgb-ufloat");
  }
  if (
    hasExt("WEBGL_compressed_texture_s3tc") ||
    hasExt("texture-compression-bc")
  ) {
    formats.add("bc1-rgba-unorm");
    formats.add("bc2-rgba-unorm");
    formats.add("bc3-rgba-unorm");
  }
  if (
    hasExt("WEBGL_compressed_texture_etc") ||
    hasExt("texture-compression-etc2")
  ) {
    formats.add("etc2-rgba8unorm");
    formats.add("etc2-rgb8unorm");
  }
  if (
    hasExt("WEBGL_compressed_texture_astc") ||
    hasExt("texture-compression-astc")
  ) {
    formats.add("astc-4x4-unorm");
  }
  return Array.from(formats);
}

function compatColorSpace(space: "srgb" | "linear" | "none"): string {
  if (space === "srgb") return SRGBColorSpace;
  if (space === "linear") return LinearSRGBColorSpace;
  return NoColorSpace;
}

/**
 * Loads raw Vulkan-format, GPU block-compressed (BC/ETC2/ASTC), and Basis Universal
 * KTX2 containers using native `@fourjs/assets` decoders.
 */
export class KTX2Loader extends ModelLoader<KTX2Texture> {
  transcoderPath = "";
  workerLimit = 4;
  workerConfig = {
    astcSupported: false,
    etc1Supported: false,
    etc2Supported: false,
    dxtSupported: false,
    bptcSupported: false,
    pvrtcSupported: false,
  };

  #basisTranscoder: BasisTranscoder | null = null;
  #wasmBinary?: Uint8Array;
  #decompressZstd?: Ktx2TranscoderConfig["decompressZstd"];
  #maximumBytes = DEFAULT_MAXIMUM_BYTES;
  #maximumWorkingBytes = DEFAULT_MAXIMUM_BYTES;
  #basisOrientation?: "trust";
  #supportedFormats?: string[];
  #initPromise?: Promise<this>;
  #disposed = false;

  protected override discard(texture: KTX2Texture) {
    texture.dispose();
  }

  #assertActive() {
    if (this.#disposed) throw new Error("KTX2Loader has been disposed.");
  }

  setTranscoderPath(path: string): this {
    if (typeof path !== "string")
      throw new TypeError("KTX2Loader transcoder path must be a string.");
    this.transcoderPath = path;
    return this;
  }

  setWorkerLimit(workerLimit: number): this {
    if (!Number.isSafeInteger(workerLimit) || workerLimit < 1)
      throw new RangeError(
        "KTX2Loader worker limit must be a positive integer.",
      );
    this.workerLimit = workerLimit;
    return this;
  }

  /** Supply a native {@link BasisTranscoder} for BasisLZ/UASTC KTX2 files and glTF KHR_texture_basisu. */
  setBasisTranscoder(transcoder: BasisTranscoder | null): this {
    this.#assertActive();
    this.#basisTranscoder = transcoder;
    return this;
  }

  /** Configure bounded Basis Wasm binary, Zstd decompressor, or byte budgets. */
  setTranscoderConfig(config: Ktx2TranscoderConfig): this {
    this.#assertActive();
    if ("basisTranscoder" in config)
      this.#basisTranscoder = config.basisTranscoder ?? null;
    if ("wasmBinary" in config) this.#wasmBinary = config.wasmBinary;
    if ("decompressZstd" in config)
      this.#decompressZstd = config.decompressZstd;
    if (config.maximumBytes !== undefined)
      this.#maximumBytes = config.maximumBytes;
    if (config.maximumWorkingBytes !== undefined)
      this.#maximumWorkingBytes = config.maximumWorkingBytes;
    if ("basisOrientation" in config)
      this.#basisOrientation = config.basisOrientation;
    this.#initPromise = undefined;
    return this;
  }

  detectSupport(renderer: RendererLike): this {
    this.#assertActive();
    const formats = collectSupportedFormats(renderer);
    this.#supportedFormats = formats;
    this.workerConfig = {
      astcSupported: formats.some((f) => f.startsWith("astc-")),
      etc1Supported: formats.some((f) => f.startsWith("etc2-")),
      etc2Supported: formats.some((f) => f.startsWith("etc2-")),
      dxtSupported: formats.some((f) => /^bc[123]-/.test(f)),
      bptcSupported: formats.some((f) => /^bc[67]/.test(f)),
      pvrtcSupported: false,
    };
    return this;
  }

  async detectSupportAsync(renderer: RendererLike): Promise<this> {
    this.#assertActive();
    if (typeof renderer.init === "function") await renderer.init();
    return this.detectSupport(renderer);
  }

  async init(): Promise<this> {
    this.#assertActive();
    if (!this.#initPromise) {
      this.#initPromise = (async () => {
        if (!this.#basisTranscoder && this.#wasmBinary) {
          this.#basisTranscoder = await createBoundedBasisTranscoder({
            wasmBinary: this.#wasmBinary,
            maximumWorkingBytes: this.#maximumWorkingBytes,
          });
        }
        return this;
      })();
    }
    return this.#initPromise;
  }

  /** Returns the configured Basis transcoder (used by {@link GLTFLoader.setKTX2Loader}). */
  async getBasisTranscoder(): Promise<BasisTranscoder | undefined> {
    await this.init();
    return this.#basisTranscoder ?? undefined;
  }

  /** Returns detected GPU block format names (used by {@link GLTFLoader.setKTX2Loader}). */
  getSupportedFormats(): readonly string[] | undefined {
    return this.#supportedFormats;
  }

  /** Returns Basis orientation policy (used by {@link GLTFLoader.setKTX2Loader}). */
  getBasisOrientation(): "trust" | undefined {
    return this.#basisOrientation;
  }

  async parse(
    buffer: ArrayBuffer,
    onLoad?: (texture: KTX2Texture) => void,
    onError?: (error: unknown) => void,
  ): Promise<KTX2Texture> {
    try {
      const texture = await this.#parseBuffer(buffer);
      onLoad?.(texture);
      return texture;
    } catch (error) {
      onError?.(error);
      throw error;
    }
  }

  async #parseBuffer(buffer: ArrayBuffer): Promise<KTX2Texture> {
    this.#assertActive();
    await this.init();
    registerExtendedTextureFormats();
    const info = parseKtx2(buffer, {
      maximumWorkingBytes: this.#maximumWorkingBytes,
    });

    // 1. Basis Universal (ETC1S / UASTC)
    if (info.vkFormat === 0 && info.dfd?.basis !== undefined) {
      if (!this.#basisTranscoder) {
        throw new Error(
          "KTX2Loader requires a Basis Universal transcoder via setBasisTranscoder() or setTranscoderConfig({ wasmBinary }) for BasisLZ/UASTC textures.",
        );
      }
      const source = this.#basisTranscoder(buffer, {
        supportedFormats: this.#supportedFormats,
      });
      if (source.levels && source.format !== "rgba8unorm") {
        const format =
          textureBlockLayouts[source.format as TextureBlockFormat]![3];
        const mipmaps: BlockMip[] = source.levels.map((data, i) => ({
          width: Math.max(1, source.width >> i),
          height: Math.max(1, source.height >> i),
          data,
        }));
        const texture = new CompressedTexture(
          mipmaps,
          source.width,
          source.height,
          format,
        );
        texture.colorSpace = compatColorSpace(source.colorSpace);
        texture.minFilter =
          mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
        texture.needsUpdate = true;
        return texture;
      }
      const texture = new DataTexture(
        source.data ?? new Uint8Array(source.width * source.height * 4),
        source.width,
        source.height,
        RGBAFormat,
        UnsignedByteType,
      );
      texture.colorSpace = compatColorSpace(source.colorSpace);
      texture.flipY = false;
      texture.generateMipmaps = !!source.mipmaps;
      texture.magFilter = LinearFilter;
      texture.minFilter = source.mipmaps
        ? LinearMipmapLinearFilter
        : LinearFilter;
      texture.needsUpdate = true;
      return texture;
    }

    // 2. Precompressed native GPU block format (BC, ETC2, ASTC)
    const blockVkFormats = new Set<number>();
    for (const layout of Object.values(textureBlockLayouts)) {
      if (!layout) continue;
      blockVkFormats.add(layout[0]);
      if (layout[4]) blockVkFormats.add(layout[0] + 1);
    }
    if (blockVkFormats.has(info.vkFormat)) {
      const common = {
        maximumBytes: this.#maximumBytes,
        maximumWorkingBytes: this.#maximumWorkingBytes,
        decompressZstd: this.#decompressZstd,
        ...(this.#supportedFormats
          ? { supportedFormats: this.#supportedFormats }
          : {}),
      };
      const layers = Math.max(1, info.layerCount);
      if (info.faceCount === 6 && layers === 1) {
        const faces: BlockFace[] = [];
        let firstAsset:
          | Awaited<
              ReturnType<ReturnType<typeof createKtx2BlockLoader>["load"]>
            >
          | undefined;
        for (let face = 0; face < 6; face++) {
          const asset = await createKtx2BlockLoader({
            ...common,
            face,
            layer: 0,
          }).load(new Response(buffer), "texture.ktx2");
          firstAsset ??= asset;
          faces.push({
            width: asset.width,
            height: asset.height,
            mipmaps: asset.levels.map((data, i) => ({
              width: Math.max(1, Math.floor(asset.width / 2 ** i)),
              height: Math.max(1, Math.floor(asset.height / 2 ** i)),
              data,
            })),
          });
        }
        const format = textureBlockLayouts[firstAsset!.format]![3];
        const texture = new CompressedCubeTexture(faces, format);
        texture.colorSpace = compatColorSpace(firstAsset!.colorSpace);
        texture.minFilter =
          firstAsset!.levels.length > 1
            ? LinearMipmapLinearFilter
            : LinearFilter;
        texture.needsUpdate = true;
        return texture;
      }
      if (layers > 1 && info.faceCount === 1) {
        const perLayer: Ktx2BlockAsset[] = [];
        for (let layer = 0; layer < layers; layer++) {
          perLayer.push(
            await createKtx2BlockLoader({ ...common, face: 0, layer }).load(
              new Response(buffer),
              "texture.ktx2",
            ),
          );
        }
        const first = perLayer[0];
        const format = textureBlockLayouts[first.format]![3];
        const mipmaps: BlockMip[] = first.levels.map((lvl, mip) => {
          const combined = new Uint8Array(lvl.byteLength * layers);
          perLayer.forEach((asset, l) =>
            combined.set(asset.levels[mip], l * lvl.byteLength),
          );
          return {
            width: Math.max(1, Math.floor(first.width / 2 ** mip)),
            height: Math.max(1, Math.floor(first.height / 2 ** mip)),
            data: combined,
          };
        });
        const texture = new CompressedArrayTexture(
          mipmaps,
          first.width,
          first.height,
          layers,
          format,
        );
        texture.colorSpace = compatColorSpace(first.colorSpace);
        texture.minFilter =
          mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
        texture.repeat.set(...first.uvTransform.repeat);
        texture.offset.set(...first.uvTransform.offset);
        texture.needsUpdate = true;
        return texture;
      }
      const asset = await createKtx2BlockLoader({
        ...common,
        face: 0,
        layer: 0,
      }).load(new Response(buffer), "texture.ktx2");
      const format = textureBlockLayouts[asset.format]![3];
      const mipmaps: BlockMip[] = asset.levels.map((data, i) => ({
        width: Math.max(1, Math.floor(asset.width / 2 ** i)),
        height: Math.max(1, Math.floor(asset.height / 2 ** i)),
        data,
      }));
      const texture = new CompressedTexture(
        mipmaps,
        asset.width,
        asset.height,
        format,
      );
      texture.colorSpace = compatColorSpace(asset.colorSpace);
      texture.minFilter =
        mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
      texture.repeat.set(...asset.uvTransform.repeat);
      texture.offset.set(...asset.uvTransform.offset);
      texture.needsUpdate = true;
      return texture;
    }

    // 3. Raw uncompressed / packed HDR Vulkan KTX2 (including KTX2Exporter output)
    const image = await createKtx2ImageLoader({
      level: 0,
      face: 0,
      layer: 0,
      maximumBytes: this.#maximumBytes,
      maximumWorkingBytes: this.#maximumWorkingBytes,
      decompressZstd: this.#decompressZstd,
    }).load(new Response(buffer), "texture.ktx2");
    const format =
      image.channels === 1
        ? RedFormat
        : image.channels === 2
          ? RGFormat
          : RGBAFormat;
    const type =
      image.data instanceof Float32Array
        ? FloatType
        : image.data instanceof Uint16Array
          ? HalfFloatType
          : UnsignedByteType;
    const texture =
      image.depth !== undefined
        ? new Data3DTexture(image.data, image.width, image.height, image.depth)
        : new DataTexture(image.data, image.width, image.height, format, type);
    texture.format = format;
    texture.type = type;
    texture.colorSpace = compatColorSpace(image.colorSpace ?? "linear");
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<KTX2Texture> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.#parseBuffer(bytes);
  }

  dispose(): this {
    this.#disposed = true;
    this.#basisTranscoder = null;
    this.#wasmBinary = undefined;
    this.#initPromise = undefined;
    return this;
  }
}
