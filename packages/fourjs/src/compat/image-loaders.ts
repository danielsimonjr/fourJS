import { reportLoadFailure } from "./console.js";
import {
  AssetManager,
  type AssetLoadOptions,
  type ImageBitmapLike,
  binaryLoader,
  createImageLoader,
  probeImage,
  DEFAULT_MAXIMUM_DECODED_BYTES,
} from "@fourjs/assets";
import { Loader } from "./file-loader.js";
import {
  CubeTexture,
  SRGBColorSpace,
  DataTexture,
  Texture,
} from "./texture.js";
import type { DataImage } from "./image-utils.js";

type Progress = Parameters<Loader["load"]>[2];
type Errors = Parameters<Loader["load"]>[3];
type ImageView = {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  crossOrigin: string | null;
  src: string;
  decode(): Promise<void>;
};
type ElementImage = typeof globalThis extends { Image: new () => infer I }
  ? I
  : ImageView;
type BitmapImage = typeof globalThis extends { ImageBitmap: new () => infer I }
  ? I
  : ImageBitmapLike;

function createElement(policy: string) {
  const { Image } = globalThis as { Image?: new () => ElementImage };
  if (!Image) throw new Error("Image loading needs a browser image element.");
  const image = new Image();
  image.crossOrigin = policy === "use-credentials" ? policy : "anonymous";
  return image;
}

// Probe the encoded bytes before invoking the browser's decoder. The caller
// keeps the decoded result even when the request's temporary manager closes.
async function decode<T extends ImageBitmapLike>(
  url: string,
  assets: AssetManager<AbortSignal>,
  options: AssetLoadOptions,
  read: (blob: Blob) => Promise<T>,
  cube = false,
): Promise<T> {
  const bytes = await assets.load(url, binaryLoader, options);
  const loader = createImageLoader((data) => read(new Blob([data])), {
    probe: cube
      ? (bytes) => {
          const info = probeImage(bytes);
          if (info && info.width !== info.height)
            throw new RangeError("Cube faces must be square.");
          return info;
        }
      : probeImage,
    maximumDecodedBytes: cube
      ? Math.floor(DEFAULT_MAXIMUM_DECODED_BYTES / 6)
      : DEFAULT_MAXIMUM_DECODED_BYTES,
    requireProbe: true,
  });
  const result = await loader.load(new Response(bytes), url);
  return result.bitmap as T;
}

async function loadElement(
  image: ElementImage,
  url: string,
  assets: AssetManager<AbortSignal>,
  options: AssetLoadOptions,
  cube = false,
) {
  await decode(
    url,
    assets,
    options,
    async (blob) => {
      const local = URL.createObjectURL(blob);
      try {
        image.src = local;
        await image.decode();
        return {
          width: image.naturalWidth,
          height: image.naturalHeight,
          close: () => {
            image.src = "";
          },
        };
      } finally {
        URL.revokeObjectURL(local);
      }
    },
    cube,
  );
  return image;
}

abstract class RasterLoader<T> extends Loader<T> {
  protected override get includeCredentials() {
    return this.withCredentials || this.crossOrigin === "use-credentials";
  }
}

/** Read a raster image into a browser image element with bounded transport and decoding. */
export class ImageLoader extends RasterLoader<ElementImage> {
  override load(
    url: string,
    onLoad?: (image: ElementImage) => void,
    onProgress?: Progress,
    onError?: Errors,
  ): ElementImage {
    const image = createElement(this.crossOrigin);
    void this.request(
      url,
      onLoad,
      onProgress,
      onError ?? reportLoadFailure,
      (url, assets, options) => loadElement(image, url, assets, options),
      () => {
        image.src = "";
      },
    );
    return image;
  }
}

/** Platform image bitmap settings, also available to applications built without lib.dom. */
export interface BitmapDecodeOptions {
  imageOrientation?: "from-image" | "flipY" | "none";
  premultiplyAlpha?: "none" | "premultiply" | "default";
  colorSpaceConversion?: "none" | "default";
  resizeWidth?: number;
  resizeHeight?: number;
  resizeQuality?: "pixelated" | "low" | "medium" | "high";
}

/** Decode a raster to a caller-owned bitmap. Close the bitmap after use. */
export class ImageBitmapLoader extends RasterLoader<BitmapImage> {
  readonly isImageBitmapLoader = true;
  options: BitmapDecodeOptions = { imageOrientation: "none" };
  /** Set options for subsequently started operations. */
  setOptions(options: BitmapDecodeOptions): this {
    this.options = { ...options };
    return this;
  }
  protected override fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return readBitmap(url, assets, options, { ...this.options });
  }
  override load(
    url: string,
    onLoad?: (bitmap: BitmapImage) => void,
    onProgress?: Progress,
    onError?: Errors,
  ) {
    void this.request(
      url,
      onLoad,
      onProgress,
      onError ?? reportLoadFailure,
      undefined,
      (bitmap) => bitmap.close(),
    );
  }
}

/** Supply a bindable texture immediately, uploading decoded pixels when ready. */
export class TextureLoader extends RasterLoader<Texture> {
  override load(
    url: string,
    onLoad?: (texture: Texture) => void,
    onProgress?: Progress,
    onError?: Errors,
  ): Texture {
    const texture = new Texture();
    let image: ElementImage;
    void this.request(
      url,
      () => {
        texture.image = image;
        texture.needsUpdate = true;
        onLoad?.(texture);
      },
      onProgress,
      onError ?? reportLoadFailure,
      async (url, assets, options) => {
        image = createElement(this.crossOrigin);
        await loadElement(image, url, assets, options);
        return texture;
      },
      () => {
        image.src = "";
      },
    );
    return texture;
  }
}

/** Load six bounded, independently tracked images into one live cube sampler. */
export class CubeTextureLoader extends RasterLoader<CubeTexture> {
  override load(
    urls: readonly string[] | string,
    onLoad?: (texture: CubeTexture) => void,
    onProgress?: Progress,
    onError: Errors = reportLoadFailure,
  ): CubeTexture {
    if (
      !Array.isArray(urls) ||
      urls.length !== 6 ||
      !Array.from(urls).every((url) => typeof url === "string" && url.length)
    )
      throw new RangeError("CubeTextureLoader expects six image URLs.");
    const texture = new CubeTexture();
    texture.colorSpace = SRGBColorSpace;
    const faces: ElementImage[] = [];
    let remaining = 6;
    let failed = false;
    function fail(error: unknown) {
      if (failed) return;
      failed = true;
      for (const image of faces) if (image) image.src = "";
      onError(error);
    }
    // Keep the bindable placeholder intact until the last face has decoded.
    // A failed group cannot publish a partial cube or abort another group.
    function ready() {
      if (failed || --remaining) return;
      texture.images = faces;
      texture.needsUpdate = true;
      onLoad?.(texture);
    }
    const paths: readonly string[] = urls;
    for (const [index, url] of paths.entries()) {
      void this.request(
        url,
        ready,
        onProgress,
        fail,
        async (path, assets, options) => {
          const image = createElement(this.crossOrigin);
          faces[index] = image;
          await loadElement(image, path, assets, options, true);
          if (failed) image.src = "";
          else if (
            image.naturalHeight !== image.naturalWidth ||
            faces.some(
              (face) =>
                face.naturalWidth && face.naturalWidth !== image.naturalWidth,
            )
          )
            throw new RangeError("Cube faces must be equally sized squares.");
          return texture;
        },
      );
    }
    return texture;
  }
  override loadAsync(
    urls: readonly string[] | string,
    onProgress?: Progress,
  ): Promise<CubeTexture> {
    return new Promise((resolve, reject) => {
      this.load(urls, resolve, onProgress, reject);
    });
  }
}

/** Parsed image and sampler settings for a packed numeric texture. */
export interface DecodedTexture {
  image?: DataImage;
  width?: number;
  height?: number;
  data?: NonNullable<DataImage["data"]>;
  wrapS?: number;
  wrapT?: number;
  magFilter?: number;
  minFilter?: number;
  format?: number;
  type?: number;
  colorSpace?: string;
  flipY?: boolean;
  generateMipmaps?: boolean;
  anisotropy?: number;
}

/** Base for synchronous and asynchronous packed numeric decoders. Override parse to interpret file bytes. */
export class DataTextureLoader extends Loader<DataTexture> {
  /** Allocate a texture before the file arrives. */
  createDataTexture(): DataTexture {
    return new DataTexture();
  }
  /** Override in the file format loader. */
  parse(_data: ArrayBuffer): DecodedTexture | Promise<DecodedTexture> {
    throw new TypeError("A data texture loader must implement parse.");
  }
  /** Capture format-specific settings before starting asynchronous transport. */
  protected parserForRequest(): (
    data: ArrayBuffer,
  ) => DecodedTexture | Promise<DecodedTexture> {
    return (data) => this.parse(data);
  }
  override load(
    url: string,
    onLoad?: (texture: DataTexture, info: DecodedTexture) => void,
    onProgress?: Progress,
    onError?: Errors,
  ): DataTexture {
    const texture = this.createDataTexture();
    const parse = this.parserForRequest();
    let info: DecodedTexture;
    void this.request(
      url,
      (result) => {
        if (texture.disposed)
          throw new Error("Cannot populate a disposed data texture.");
        const { image, width, height, data } = info;
        const source =
          image ??
          (width !== undefined && height !== undefined && data
            ? { width, height, data }
            : null);
        if (
          !source?.data ||
          !(
            source.data instanceof Uint8Array ||
            source.data instanceof Uint16Array ||
            source.data instanceof Float32Array
          ) ||
          source.data.byteLength > DEFAULT_MAXIMUM_DECODED_BYTES
        )
          throw new TypeError(
            "Expected packed unsigned-byte, half-float or float pixels within the decode limit.",
          );
        const settings = {
          image: source,
          wrapS: info.wrapS,
          wrapT: info.wrapT,
          magFilter: info.magFilter,
          minFilter: info.minFilter,
          format: info.format,
          type: info.type,
          anisotropy: info.anisotropy,
          colorSpace: info.colorSpace,
          flipY: info.flipY,
          generateMipmaps: info.generateMipmaps,
        };
        // Validate before changing the placeholder. A material may be drawing it already.
        const candidate = new DataTexture();
        candidate.setValues(texture);
        candidate.setValues(settings);
        candidate.validate();
        texture.setValues(settings);
        texture.needsUpdate = true;
        onLoad?.(result, info);
      },
      onProgress,
      onError ?? reportLoadFailure,
      async (url, assets, options) => {
        info = await parse(await assets.load(url, binaryLoader, options));
        return texture;
      },
    );
    return texture;
  }
}

/** Decode a bounded bitmap with caller-selected color conversion and orientation. Close the result after use. */
export function readBitmap(
  url: string,
  assets: AssetManager<AbortSignal>,
  options: AssetLoadOptions,
  settings: BitmapDecodeOptions,
) {
  const { createImageBitmap } = globalThis as {
    createImageBitmap?: (
      blob: Blob,
      options: BitmapDecodeOptions,
    ) => Promise<BitmapImage>;
  };
  if (!createImageBitmap)
    throw new Error("ImageBitmap loading needs createImageBitmap.");
  return decode(url, assets, options, async (blob) => {
    if (
      settings.resizeWidth !== undefined ||
      settings.resizeHeight !== undefined
    ) {
      const header = probeImage(await blob.arrayBuffer())!;
      const w =
        settings.resizeWidth ??
        Math.ceil((header.width * settings.resizeHeight!) / header.height);
      const h =
        settings.resizeHeight ??
        Math.ceil((header.height * settings.resizeWidth!) / header.width);
      if (
        !Number.isSafeInteger(w) ||
        !Number.isSafeInteger(h) ||
        w < 1 ||
        h < 1 ||
        w * h * 4 > DEFAULT_MAXIMUM_DECODED_BYTES
      )
        throw new RangeError("Invalid image resize dimensions.");
    }
    return createImageBitmap(blob, settings);
  });
}
