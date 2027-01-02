import { reportLoadFailure } from "../../console.js";
import {
  AssetManager,
  binaryLoader,
  createGltfLoader,
  DEFAULT_MAXIMUM_BYTES,
  probeImage,
  type AssetLoadOptions,
  type AssetRequestOptions,
  type BasisTranscoder,
  type DracoDecoder,
  type GltfMeshoptDecoder,
  type GltfLoaderOptions,
  type TexelDecodeLike,
} from "@fourjs/assets";
import { Loader } from "../../file-loader.js";
import type { DRACOLoader } from "./DRACOLoader.js";
import type { KTX2Loader } from "./KTX2Loader.js";
import { convertGltf, type GLTF } from "./gltf-scene.js";
import type {
  GLTFGaussianSplatLoaderExtension,
  GLTFSplatParserLike,
} from "./GLTFGaussianSplatLoaderExtension.js";
export type { GLTF } from "./gltf-scene.js";

type Input = string | ArrayBuffer | ArrayBufferView | Record<string, unknown>;
type Bitmap = { width: number; height: number; close(): void };
type SplatPluginFactory = (
  parser: GLTFSplatParserLike,
) => GLTFGaussianSplatLoaderExtension;
type SplatDecoder = NonNullable<GltfLoaderOptions["gaussianSplats"]>;

// The native loader checks the probed size and expansion ratio before this
// browser decoder runs. The package is also usable without DOM declarations.
async function bitmapPixels(data: ArrayBuffer) {
  const { createImageBitmap, OffscreenCanvas } = globalThis as {
    createImageBitmap?: (blob: Blob) => Promise<Bitmap>;
    OffscreenCanvas?: new (
      width: number,
      height: number,
    ) => {
      getContext(context: "2d"): {
        drawImage(image: Bitmap, x: number, y: number): void;
        getImageData(
          x: number,
          y: number,
          width: number,
          height: number,
        ): { data: Uint8ClampedArray };
      } | null;
    };
  };
  const dimensions = probeImage(data);
  if (!dimensions || !createImageBitmap || !OffscreenCanvas)
    throw new Error(
      "Supply setTextureDecoder() for this image format or environment.",
    );
  const bitmap = await createImageBitmap(new Blob([data]));
  try {
    const { width, height } = bitmap;
    if (width !== dimensions.width || height !== dimensions.height)
      throw new Error("Decoded image dimensions differ from the header.");
    const ctx = new OffscreenCanvas(width, height).getContext("2d");
    if (!ctx) throw new Error("No canvas context for glTF textures.");
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    return {
      width,
      height,
      data: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
    };
  } finally {
    bitmap.close();
  }
}

/** Loads glTF 2.0 or GLB triangles, lines, points and registered Gaussian splats. */
export class GLTFLoader extends Loader<GLTF> {
  #meshopt?: GltfMeshoptDecoder;
  #dracoLoader: DRACOLoader | null = null;
  #ktx2Loader: KTX2Loader | null = null;
  #pixels: TexelDecodeLike = bitmapPixels;
  #parses = new Set<AbortController>();
  #splatPlugin?: SplatPluginFactory;

  /** Registers the Gaussian splat extension for subsequent loads. */
  register(factory: SplatPluginFactory): this {
    this.#splatPlugin = factory;
    return this;
  }

  #splatDecoder(): SplatDecoder | undefined {
    const factory = this.#splatPlugin;
    if (!factory) return undefined;
    const extensions = new WeakMap<
      Parameters<SplatDecoder>[0],
      GLTFGaussianSplatLoaderExtension
    >();
    return (...args) => {
      const [context] = args;
      let extension = extensions.get(context);
      if (!extension) {
        extension = factory({
          json: context.document,
          getDependency(_type, index) {
            const { array, itemSize } = context.readFloatAccessor(index);
            return Promise.resolve({
              count: array.length / itemSize,
              itemSize,
              getComponent: (element: number, component: number) =>
                array[element * itemSize + component],
            });
          },
        });
        extensions.set(context, extension);
      }
      return extension.decodePrimitive(...args);
    };
  }

  /** Attach a compatibility {@link DRACOLoader} for `KHR_draco_mesh_compression`. */
  setDRACOLoader(dracoLoader: DRACOLoader | null) {
    this.#dracoLoader = dracoLoader;
    return this;
  }

  /** Attach a compatibility {@link KTX2Loader} for `KHR_texture_basisu`. */
  setKTX2Loader(ktx2Loader: KTX2Loader | null) {
    this.#ktx2Loader = ktx2Loader;
    return this;
  }

  /** Supply a trusted decoder for EXT_meshopt_compression or KHR_meshopt_compression. */
  setMeshoptDecoder(decoder: GltfMeshoptDecoder) {
    this.#meshopt = decoder;
    return this;
  }

  /** Override the browser image decoder with a top-row-first RGBA8 decoder. */
  setTextureDecoder(decoder: TexelDecodeLike) {
    this.#pixels = decoder;
    return this;
  }

  override abort() {
    for (const controller of this.#parses) controller.abort();
    return super.abort();
  }

  async #decoder(assets: AssetManager<AbortSignal>, path?: string) {
    const manager = this.manager;
    let dracoDecoder: DracoDecoder | undefined;
    if (this.#dracoLoader) {
      dracoDecoder = await this.#dracoLoader.createPrimitiveDecoder();
    }
    let basisTranscoder: BasisTranscoder | undefined;
    let supportedFormats: readonly string[] | undefined;
    let basisOrientation: "trust" | undefined;
    if (this.#ktx2Loader) {
      basisTranscoder = await this.#ktx2Loader.getBasisTranscoder();
      supportedFormats = this.#ktx2Loader.getSupportedFormats();
      basisOrientation = this.#ktx2Loader.getBasisOrientation();
    }
    return createGltfLoader({
      resourcePath: this.resourcePath || path,
      meshoptDecoder: this.#meshopt,
      dracoDecoder,
      basisTranscoder,
      supportedFormats,
      basisOrientation,
      gaussianSplats: this.#splatDecoder(),
      decodeTexture: this.#pixels,
      decodeWebp: this.#pixels,
      decodeAvif: this.#pixels,
      probeTexture: probeImage,
      // The native loader validates relative references before resolving them.
      // A URL modifier can then associate a local file with its in-memory bytes.
      fetch: async (url, init) => {
        const resolved = manager.resolveURL(url);
        manager.itemStart(resolved);
        try {
          const signal =
            init?.signal instanceof AbortSignal
              ? init.signal
              : manager.abortController?.signal;
          const bytes = await assets.load(resolved, binaryLoader, { signal });
          return new Response(bytes);
        } catch (error) {
          manager.itemError(resolved);
          throw error;
        } finally {
          manager.itemEnd(resolved);
        }
      },
    });
  }

  /** Release decoded scene resources if cancellation wins just before delivery. */
  override load(
    url: string,
    onLoad?: (scene: GLTF) => void,
    onProgress?: Parameters<Loader<GLTF>["load"]>[2],
    onError?: (error: unknown) => void,
  ): void {
    void this.request(
      url,
      onLoad,
      onProgress,
      onError ?? reportLoadFailure,
      undefined,
      (scene) => scene.dispose(),
    );
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
    sourcePath: string,
  ) {
    const decoder = await this.#decoder(assets);
    // The transport URL can name a blob. Resolve companions relative to the
    // original document path before passing each one to the URL modifier.
    const asset = await assets.load(
      url,
      {
        name: decoder.name,
        load: (response, _url, context) =>
          decoder.load(response, sourcePath, context),
      },
      options,
    );
    return convertGltf(asset);
  }

  /** Decode in-memory JSON or GLB; path is the base directory for companion resources. */
  async parseAsync(input: Input, path = ""): Promise<GLTF> {
    const data =
      typeof input === "string" ||
      input instanceof ArrayBuffer ||
      ArrayBuffer.isView(input)
        ? input
        : JSON.stringify(input);
    if (
      (typeof data === "string" ? data.length : data.byteLength) >
      DEFAULT_MAXIMUM_BYTES
    )
      throw new RangeError("glTF input exceeds the byte limit.");
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
    if (bytes.byteLength > DEFAULT_MAXIMUM_BYTES)
      throw new RangeError("glTF input exceeds the byte limit.");
    const request: AssetRequestOptions = {
      headers: { ...this.requestHeader },
      credentials: this.withCredentials ? "include" : "same-origin",
      priority: this.priority,
      cache: this.cache,
    };
    const assets = new AssetManager<AbortSignal>({
      abortController: () => new AbortController(),
      requestOptions: () => request,
    });
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      this.manager.abortController.signal,
    ]);
    this.#parses.add(controller);
    try {
      const loader = await this.#decoder(assets, path || this.path);
      const asset = await loader.load(new Response(bytes), "model.gltf", {
        signal,
      });
      try {
        signal.throwIfAborted();
        return convertGltf(asset);
      } finally {
        asset.dispose();
      }
    } finally {
      this.#parses.delete(controller);
      assets.dispose();
    }
  }

  /** Callback form of parseAsync. */
  parse(
    data: Input,
    path: string,
    onLoad: (gltf: GLTF) => void,
    onError: (error: unknown) => void = reportLoadFailure,
  ): void {
    void this.parseAsync(data, path).then(onLoad, onError);
  }
}
